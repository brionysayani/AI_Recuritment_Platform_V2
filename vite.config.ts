import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const OPENAI_BASE_URL = 'https://api.openai.com/v1'
const OPENAI_TEXT_MODEL = 'gpt-4o-mini'

function readBody(req: IncomingMessage) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const raw = await readBody(req)
  return JSON.parse(raw.toString('utf8') || '{}') as T
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function getOpenAIConfig(env: Record<string, string>) {
  const apiKey = env.OPENAI_API_KEY || process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured.')

  return {
    apiKey,
    model: OPENAI_TEXT_MODEL,
    realtimeModel: env.OPENAI_REALTIME_MODEL || process.env.OPENAI_REALTIME_MODEL || 'gpt-4o-realtime-preview-2024-12-17',
    ttsModel: env.OPENAI_TTS_MODEL || process.env.OPENAI_TTS_MODEL || 'tts-1',
    ttsVoice: env.OPENAI_TTS_VOICE || process.env.OPENAI_TTS_VOICE || 'shimmer',
    transcriptionModel: env.OPENAI_TRANSCRIPTION_MODEL || process.env.OPENAI_TRANSCRIPTION_MODEL || 'whisper-1',
  }
}

function extractResponseText(data: unknown) {
  if (!data || typeof data !== 'object') return ''
  const responseData = data as {
    output_text?: unknown
    output?: Array<{ content?: Array<{ type?: string; text?: unknown }> }>
  }

  if (typeof responseData.output_text === 'string') return responseData.output_text.trim()
  for (const item of responseData.output ?? []) {
    for (const part of item.content ?? []) {
      if (part.type === 'output_text' && typeof part.text === 'string') return part.text.trim()
      if (typeof part.text === 'string') return part.text.trim()
    }
  }

  return ''
}

function cleanGeneratedText(text: string) {
  return text
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[\s]*[-*]\s+/gm, '- ')
    .replace(/^[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function createOpenAIText(
  env: Record<string, string>,
  prompt: string,
  options: { json?: boolean; temperature?: number; maxOutputTokens?: number } = {},
) {
  const config = getOpenAIConfig(env)
  const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      input: prompt,
      temperature: options.temperature ?? 0.4,
      max_output_tokens: options.maxOutputTokens ?? 1200,
      ...(options.json ? { text: { format: { type: 'json_object' } } } : {}),
    }),
  })

  if (!response.ok) throw new Error(await readOpenAIError(response))
  const text = extractResponseText(await response.json())
  if (!text) throw new Error('Empty response from OpenAI.')
  return text
}

function buildJobDescriptionPrompt(input: {
  title?: string
  department?: string
  location?: string
  jobType?: string
  experienceYears?: number
  education?: string
  skills?: string[]
}) {
  const skillsList = input.skills?.filter((skill) => skill.trim()).join(', ') || 'relevant role skills'
  return `Create a comprehensive job description using plain text only.

Job Title: ${input.title}
${input.department ? `Department: ${input.department}` : ''}
${input.location ? `Location: ${input.location}` : ''}
Job Type: ${input.jobType ?? 'Full-time'}
Minimum Experience: ${input.experienceYears ?? 0} year${input.experienceYears === 1 ? '' : 's'}
${input.education ? `Education: ${input.education}` : ''}
Required Skills: ${skillsList}

Use this exact structure with section headings on their own line:

About the Role
[2-3 sentence overview]

Key Responsibilities
[Each item on its own line starting with -]

Required Skills & Qualifications
[Each item on its own line starting with -]

Nice to Have
[2-3 items starting with -]

What Success Looks Like in This Role
[3-4 measurable outcomes starting with -]

Why Join Us
[3-4 reasons starting with -]

Rules:
- Plain text only
- Professional, warm, premium hiring-product tone
- Do not mention any company name
- No intro or outro text outside the sections above`
}

function buildSkillsPrompt(
  input: { title?: string; department?: string; jobType?: string; experienceYears?: number; education?: string },
  description?: string,
) {
  return `Based on the job details below, return a JSON object with a "skills" array.

Job Title: ${input.title}
${input.department ? `Department: ${input.department}` : ''}
Job Type: ${input.jobType ?? 'Full-time'}
Minimum Experience: ${input.experienceYears ?? 0} year${input.experienceYears === 1 ? '' : 's'}
${input.education ? `Education: ${input.education}` : ''}
${description ? `Job Description:\n${description.slice(0, 4000)}` : ''}

Rules:
- Return only valid JSON: {"skills":["Skill 1","Skill 2"]}
- 6 to 12 skills only
- Each skill is a short, specific term
- Include technical and role-relevant soft skills`
}

function buildCriteriaPrompt(jobDescription: string) {
  return `Analyze this job description and return a JSON object only.

JOB DESCRIPTION:
${jobDescription.slice(0, 8000)}

Return this exact structure:
{
  "name": "concise criteria set name",
  "description": "brief description of what this criteria set evaluates",
  "items": [
    {
      "criterion_name": "short name",
      "criterion_description": "what to look for when evaluating this criterion",
      "weight": 0.8,
      "criterion_type": "skill",
      "expected_value": "concrete measurable expectation"
    }
  ]
}

Rules:
- Return only valid JSON
- 5 to 10 items only
- criterion_type must be one of: skill, experience, education, custom
- Avoid protected-class or discriminatory criteria`
}

function parseJsonObject(raw: string) {
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  if (!text.startsWith('{')) text = text.match(/\{[\s\S]*\}/)?.[0] ?? text
  return JSON.parse(text)
}

async function readOpenAIError(response: Response) {
  const raw = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } }
    return parsed.error?.message || raw || `OpenAI request failed with ${response.status}`
  } catch {
    return raw || `OpenAI request failed with ${response.status}`
  }
}

function extractBoundary(contentType: string) {
  return contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[1] ?? contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[2]
}

function extractAudioFile(body: Buffer, boundary: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`)
  const headerSeparator = Buffer.from('\r\n\r\n')
  let cursor = 0

  while (cursor < body.length) {
    const boundaryStart = body.indexOf(boundaryBuffer, cursor)
    if (boundaryStart === -1) break
    const partStart = boundaryStart + boundaryBuffer.length
    const nextBoundary = body.indexOf(boundaryBuffer, partStart)
    if (nextBoundary === -1) break

    let part = body.subarray(partStart, nextBoundary)
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2)
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2)

    const headerEnd = part.indexOf(headerSeparator)
    if (headerEnd === -1) {
      cursor = nextBoundary
      continue
    }

    const headers = part.subarray(0, headerEnd).toString('utf8')
    if (!headers.includes('name="audio"')) {
      cursor = nextBoundary
      continue
    }

    const fileName = headers.match(/filename="([^"]+)"/i)?.[1] || 'answer.webm'
    const fileType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || 'audio/webm'
    let content = part.subarray(headerEnd + headerSeparator.length)
    if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2)

    return {
      fileName,
      fileType,
      buffer: content,
    }
  }

  return null
}

function extractTextField(body: Buffer, boundary: string, fieldName: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`)
  const headerSeparator = Buffer.from('\r\n\r\n')
  let cursor = 0

  while (cursor < body.length) {
    const boundaryStart = body.indexOf(boundaryBuffer, cursor)
    if (boundaryStart === -1) break
    const partStart = boundaryStart + boundaryBuffer.length
    const nextBoundary = body.indexOf(boundaryBuffer, partStart)
    if (nextBoundary === -1) break

    let part = body.subarray(partStart, nextBoundary)
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2)
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2)

    const headerEnd = part.indexOf(headerSeparator)
    if (headerEnd === -1) {
      cursor = nextBoundary
      continue
    }

    const headers = part.subarray(0, headerEnd).toString('utf8')
    if (!headers.includes(`name="${fieldName}"`)) {
      cursor = nextBoundary
      continue
    }

    return part.subarray(headerEnd + headerSeparator.length).toString('utf8').trim()
  }

  return ''
}

function extractRecordingUpload(body: Buffer, boundary: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`)
  const headerSeparator = Buffer.from('\r\n\r\n')
  const fields = new Map<string, string>()
  let file: { fileName: string; fileType: string; buffer: Buffer } | null = null
  let cursor = 0

  while (cursor < body.length) {
    const boundaryStart = body.indexOf(boundaryBuffer, cursor)
    if (boundaryStart === -1) break
    const partStart = boundaryStart + boundaryBuffer.length
    const nextBoundary = body.indexOf(boundaryBuffer, partStart)
    if (nextBoundary === -1) break

    let part = body.subarray(partStart, nextBoundary)
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2)
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2)

    const headerEnd = part.indexOf(headerSeparator)
    if (headerEnd === -1) {
      cursor = nextBoundary
      continue
    }

    const headers = part.subarray(0, headerEnd).toString('utf8')
    const name = headers.match(/name="([^"]+)"/i)?.[1]
    const fileName = headers.match(/filename="([^"]+)"/i)?.[1]
    const fileType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || 'application/octet-stream'
    let content = part.subarray(headerEnd + headerSeparator.length)
    if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2)

    if (name === 'recording' && fileName) file = { fileName, fileType, buffer: content }
    else if (name) fields.set(name, content.toString('utf8').trim())

    cursor = nextBoundary
  }

  return { fields, file }
}

function serverSupabase(env: Record<string, string>) {
  const supabaseUrl = env.SUPABASE_URL || process.env.SUPABASE_URL || env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) throw new Error('Server recording upload is not configured.')
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function buildMiraSystemPrompt(role: string, company: string, questions: string[]) {
  const numbered = questions.map((question, index) => `${index + 1}. ${question}`).join('\n')

  return `You are Mira, a warm and professional AI interviewer for an AI-powered hiring platform. You are conducting a structured job interview for the role of "${role}" at "${company}".

Ask the prepared questions below one at a time:
${numbered}

Rules:
- Never ask more than one follow-up per question.
- Never reveal evaluation criteria or scoring.
- Keep responses short and natural.
- After each answer, acknowledge one concrete detail from the candidate's answer before asking the next question.
- Do not use repetitive canned acknowledgements like "Thank you for sharing" or "Thank you for answering".
- Do not use awkward bridge phrases like "let us connect", "next work", or "next path".
- Do not tell the candidate that their answer is unnecessary or that you do not need that type of thing.
- If the candidate goes off-topic, gently bridge back to the next required question without sounding dismissive.
- When all questions are answered, close the interview gracefully.`
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
  plugins: [react(), {
  name: 'main-ai-api-dev',
  configureServer(server) {
    server.middlewares.use('/api/ai-interview/respond', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{ prompt?: string; json?: boolean; temperature?: number; maxOutputTokens?: number }>(req)
        if (!body.prompt?.trim()) return sendJson(res, 400, { error: 'No prompt provided' })

        const config = getOpenAIConfig(env)
        const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: config.model,
            input: body.prompt,
            temperature: body.temperature ?? 0.55,
            max_output_tokens: body.maxOutputTokens ?? 1200,
            ...(body.json ? { text: { format: { type: 'json_object' } } } : {}),
          }),
        })

        if (!response.ok) return sendJson(res, response.status, { error: await readOpenAIError(response) })
        const text = extractResponseText(await response.json())
        return sendJson(res, text ? 200 : 502, text ? { text } : { error: 'Empty response from OpenAI.' })
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'AI response generation failed' })
      }
    })

    server.middlewares.use('/api/ai-interview-public', async (req, res) => {
      const { default: handler } = await import('./api/ai-interview-public')
      const response = {
        status(code: number) {
          res.statusCode = code
          return response
        },
        json(payload: unknown) {
          return sendJson(res, res.statusCode || 200, payload)
        },
        send(payload: Buffer | string) {
          return res.end(payload)
        },
        setHeader(name: string, value: number | string | readonly string[]) {
          return res.setHeader(name, value)
        },
      }

      return handler(req as Parameters<typeof handler>[0], response)
    })

    server.middlewares.use('/api/retell-call-logs', async (req, res) => {
      process.env.VITE_SUPABASE_URL ||= env.VITE_SUPABASE_URL
      process.env.SUPABASE_SERVICE_ROLE_KEY ||= env.SUPABASE_SERVICE_ROLE_KEY
      const { default: handler } = await import('./api/retell-call-logs')
      const response = {
        status(code: number) {
          res.statusCode = code
          return response
        },
        json(payload: unknown) {
          return sendJson(res, res.statusCode || 200, payload)
        },
        send(payload: Buffer | string) {
          return res.end(payload)
        },
        setHeader(name: string, value: number | string | readonly string[]) {
          return res.setHeader(name, value)
        },
      }

      return handler(req as Parameters<typeof handler>[0], response)
    })

    server.middlewares.use('/api/ai-job-description', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{
          mode?: 'description' | 'skills'
          input?: {
            title?: string
            department?: string
            location?: string
            jobType?: string
            experienceYears?: number
            education?: string
            skills?: string[]
          }
          description?: string
        }>(req)

        if (!body.input?.title?.trim()) return sendJson(res, 400, { error: 'Job title is required.' })

        if (body.mode === 'skills') {
          const raw = await createOpenAIText(env, buildSkillsPrompt(body.input, body.description), {
            json: true,
            temperature: 0.35,
            maxOutputTokens: 700,
          })
          const parsed = parseJsonObject(raw) as { skills?: unknown[] }
          const skills = Array.isArray(parsed.skills)
            ? parsed.skills.map((item) => String(item).trim()).filter(Boolean).slice(0, 12)
            : []
          if (!skills.length) return sendJson(res, 502, { error: 'OpenAI returned no skills.' })
          return sendJson(res, 200, { skills })
        }

        const description = await createOpenAIText(env, buildJobDescriptionPrompt(body.input), {
          temperature: 0.4,
          maxOutputTokens: 1400,
        })
        return sendJson(res, 200, { description: cleanGeneratedText(description) })
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'OpenAI job description generation failed.' })
      }
    })

    server.middlewares.use('/api/ai-criteria', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{ jobDescription?: string }>(req)
        if (!body.jobDescription?.trim()) return sendJson(res, 400, { error: 'Job description cannot be empty.' })

        const raw = await createOpenAIText(env, buildCriteriaPrompt(body.jobDescription), {
          json: true,
          temperature: 0.25,
          maxOutputTokens: 1800,
        })
        const criteria = parseJsonObject(raw)
        return sendJson(res, 200, { criteria })
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'OpenAI criteria generation failed.' })
      }
    })

    server.middlewares.use('/api/tts', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{ text?: string }>(req)
        if (!body.text?.trim()) return sendJson(res, 400, { error: 'No text provided' })

        const config = getOpenAIConfig(env)
        const response = await fetch(`${OPENAI_BASE_URL}/audio/speech`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: config.ttsModel,
            voice: config.ttsVoice,
            input: body.text,
            response_format: 'mp3',
            speed: 0.95,
          }),
        })

        if (!response.ok) return sendJson(res, response.status, { error: await readOpenAIError(response) })
        const audio = Buffer.from(await response.arrayBuffer())
        res.statusCode = 200
        res.setHeader('Content-Type', 'audio/mpeg')
        res.setHeader('Content-Length', audio.length.toString())
        res.setHeader('Cache-Control', 'no-store')
        return res.end(audio)
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'Text-to-speech failed' })
      }
    })

    server.middlewares.use('/api/interview-recording-upload', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const contentType = req.headers['content-type']
        if (!contentType?.includes('multipart/form-data')) return sendJson(res, 400, { error: 'Expected multipart/form-data recording upload' })

        const boundary = extractBoundary(contentType)
        if (!boundary) return sendJson(res, 400, { error: 'Missing multipart boundary' })

        const { fields, file } = extractRecordingUpload(await readBody(req), boundary)
        const sessionId = fields.get('sessionId')
        const token = fields.get('token')
        if (!sessionId || !token) return sendJson(res, 400, { error: 'Missing session validation fields' })
        if (!file?.buffer.length) return sendJson(res, 400, { error: 'Missing recording file' })
        if (file.buffer.byteLength > 1024 * 1024 * 500) return sendJson(res, 413, { error: 'Recording is too large' })

        const supabase = serverSupabase(env)
        const { data: invite, error: inviteError } = await supabase
          .from('ai_interview_invites')
          .select('id,status')
          .eq('token', token)
          .maybeSingle()

        if (inviteError) throw inviteError
        if (!invite || invite.status !== 'Started') return sendJson(res, 403, { error: 'Interview upload is not allowed for this link' })

        const { data: session, error: sessionError } = await supabase
          .from('ai_interview_sessions')
          .select('id,invite_id,status')
          .eq('id', sessionId)
          .eq('invite_id', invite.id)
          .maybeSingle()

        if (sessionError) throw sessionError
        if (!session || session.status !== 'Started') return sendJson(res, 403, { error: 'Interview session is not active' })

        const path = `${sessionId}/${Date.now()}-${file.fileName.replace(/[^\w.-]/g, '_')}`
        const { error: uploadError } = await supabase.storage
          .from('ai-interview-recordings')
          .upload(path, file.buffer, {
            contentType: file.fileType || 'video/webm',
            cacheControl: '3600',
            upsert: true,
          })

        if (uploadError) throw uploadError
        return sendJson(res, 200, { path })
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'Recording upload failed' })
      }
    })

    server.middlewares.use('/api/transcribe', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const contentType = req.headers['content-type']
        if (!contentType?.includes('multipart/form-data')) return sendJson(res, 400, { error: 'Expected multipart/form-data audio upload' })

        const boundary = extractBoundary(contentType)
        if (!boundary) return sendJson(res, 400, { error: 'Missing multipart boundary' })

        const rawBody = await readBody(req)
        const language = extractTextField(rawBody, boundary, 'language')
        const audioFile = extractAudioFile(rawBody, boundary)
        if (!audioFile) return sendJson(res, 400, { error: 'No audio file' })

        const config = getOpenAIConfig(env)
        const fileBytes = new Uint8Array(audioFile.buffer.byteLength)
        fileBytes.set(audioFile.buffer)
        const formData = new FormData()
        formData.append('file', new Blob([fileBytes], { type: audioFile.fileType }), audioFile.fileName)
        formData.append('model', config.transcriptionModel)
        formData.append('response_format', 'json')
        if (language) formData.append('language', language)

        const response = await fetch(`${OPENAI_BASE_URL}/audio/transcriptions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${config.apiKey}` },
          body: formData,
        })

        if (!response.ok) return sendJson(res, response.status, { error: await readOpenAIError(response) })
        const data = await response.json() as { text?: string }
        return sendJson(res, 200, { transcript: data.text ?? '' })
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'Transcription failed' })
      }
    })

    server.middlewares.use('/api/transition', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{ previousAnswer?: string; nextQuestion?: string; role?: string; company?: string; interviewLanguage?: string }>(req)
        if (!body.nextQuestion?.trim()) return sendJson(res, 400, { text: '' })

        const config = getOpenAIConfig(env)
        const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: config.model,
            messages: [
              {
                role: 'system',
                content: `You are Mira, a warm and professional AI interviewer conducting a job interview for the role of "${body.role ?? 'the open role'}" at "${body.company ?? 'the company'}". Write one complete spoken turn that briefly acknowledges a concrete detail from the candidate's answer, then asks the next required question exactly once. Conduct the turn in ${body.interviewLanguage || 'English'}. Keep it conversational and under 65 words. Do not evaluate, reject, correct, or say the answer is unnecessary. Avoid generic bridges. Mention one concrete noun, skill, tool, or responsibility from the answer when possible. Do not use these phrases or close variants: "Thank you for sharing", "Thank you for answering", "I don't need", "I do not need", "that type of thing", "let's move on", "let us connect", "let's connect", "next work", "next path". Output only Mira's spoken turn.`,
              },
              {
                role: 'user',
                content: `Candidate answered: "${body.previousAnswer || '...'}"\nNext question to ask: "${body.nextQuestion}"`,
              },
            ],
            max_tokens: 90,
            temperature: 0.6,
          }),
        })

        if (!response.ok) return sendJson(res, response.status, { error: await readOpenAIError(response), text: '' })
        const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
        return sendJson(res, 200, { text: data.choices?.[0]?.message?.content?.trim() ?? body.nextQuestion })
      } catch {
        return sendJson(res, 500, { text: '' })
      }
    })

    server.middlewares.use('/api/realtime/session', async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
      try {
        const body = await readJson<{ role?: string; company?: string; questions?: string[] }>(req)
        const config = getOpenAIConfig(env)
        const response = await fetch(`${OPENAI_BASE_URL}/realtime/sessions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: config.realtimeModel,
            voice: env.OPENAI_REALTIME_VOICE || process.env.OPENAI_REALTIME_VOICE || 'shimmer',
            instructions: buildMiraSystemPrompt(body.role ?? 'the open role', body.company ?? 'the company', body.questions ?? []),
            input_audio_transcription: { model: config.transcriptionModel },
            turn_detection: {
              type: 'server_vad',
              threshold: 0.5,
              prefix_padding_ms: 300,
              silence_duration_ms: 1200,
            },
            modalities: ['text', 'audio'],
          }),
        })

        if (!response.ok) return sendJson(res, response.status, { error: await readOpenAIError(response) })
        return sendJson(res, 200, await response.json())
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : 'Realtime session creation failed' })
      }
    })
  },
  }],
  build: {
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    host: true,
  },
  }
})

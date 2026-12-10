import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { extractResponseText, getOpenAIConfig, OPENAI_BASE_URL, openAIHeaders, readOpenAIError } from './_lib/openai.js';

interface JobDescriptionInput {
  title?: string;
  department?: string;
  location?: string;
  jobType?: string;
  experienceYears?: number;
  education?: string;
  skills?: string[];
}

interface RequestBody {
  mode?: 'description' | 'skills';
  input?: JobDescriptionInput;
  description?: string;
}

function cleanMarkdown(text: string): string {
  return text
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[\s]*[-*]\s+/gm, '- ')
    .replace(/^[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildDescriptionPrompt(input: JobDescriptionInput): string {
  const skillsList = input.skills?.filter((skill) => skill.trim()).join(', ') || 'relevant role skills';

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
- No intro or outro text outside the sections above`;
}

function buildSkillsPrompt(input: JobDescriptionInput, description?: string): string {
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
- Include technical and role-relevant soft skills`;
}

async function createOpenAIText(prompt: string, options: { json?: boolean; maxOutputTokens?: number }) {
  const config = getOpenAIConfig();
  const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
    method: 'POST',
    headers: openAIHeaders(config.apiKey),
    body: JSON.stringify({
      model: config.model,
      input: prompt,
      temperature: 0.4,
      max_output_tokens: options.maxOutputTokens ?? 1200,
      ...(options.json ? { text: { format: { type: 'json_object' } } } : {}),
    }),
  });

  if (!response.ok) {
    throw new Error(await readOpenAIError(response));
  }

  const text = extractResponseText(await response.json());
  if (!text) throw new Error('Empty response from OpenAI.');
  return text;
}

function parseSkills(raw: string) {
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const match = text.match(/\{[\s\S]*\}/);
  if (match) text = match[0];
  const parsed = JSON.parse(text) as unknown;
  const skills = parsed && typeof parsed === 'object' ? (parsed as { skills?: unknown }).skills : null;
  if (!Array.isArray(skills)) throw new Error('OpenAI did not return a skills array.');
  return skills.map((item) => String(item).trim()).filter(Boolean).slice(0, 12);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { mode, input, description } = req.body as RequestBody;
    if (!input?.title?.trim()) return res.status(400).json({ error: 'Job title is required.' });

    if (mode === 'skills') {
      const raw = await createOpenAIText(buildSkillsPrompt(input, description), { json: true, maxOutputTokens: 700 });
      return res.status(200).json({ skills: parseSkills(raw) });
    }

    const text = await createOpenAIText(buildDescriptionPrompt(input), { maxOutputTokens: 1400 });
    return res.status(200).json({ description: cleanMarkdown(text) });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'OpenAI job description generation failed.',
    });
  }
}

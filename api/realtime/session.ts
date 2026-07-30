import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { getOpenAIConfig, OPENAI_BASE_URL, openAIHeaders, readOpenAIError } from '../_lib/openai.js';

interface RealtimeBody {
  role?: string;
  company?: string;
  questions?: string[];
}

function buildMiraSystemPrompt(role: string, company: string, questions: string[]) {
  const numbered = questions.map((question, index) => `${index + 1}. ${question}`).join('\n');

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
- When all questions are answered, close the interview gracefully.`;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { role, company, questions } = req.body as RealtimeBody;
    const config = getOpenAIConfig();
    const response = await fetch(`${OPENAI_BASE_URL}/realtime/sessions`, {
      method: 'POST',
      headers: openAIHeaders(config.apiKey),
      body: JSON.stringify({
        model: config.realtimeModel,
        voice: process.env.OPENAI_REALTIME_VOICE || 'shimmer',
        instructions: buildMiraSystemPrompt(role ?? 'the open role', company ?? 'the company', questions ?? []),
        input_audio_transcription: { model: config.transcriptionModel },
        turn_detection: {
          type: 'server_vad',
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: 1200,
        },
        modalities: ['text', 'audio'],
      }),
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: await readOpenAIError(response) });
    }

    return res.status(200).json(await response.json());
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Realtime session creation failed',
    });
  }
}

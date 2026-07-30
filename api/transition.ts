import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getOpenAIConfig, OPENAI_BASE_URL, openAIHeaders, readOpenAIError } from './_lib/openai.js';

interface TransitionBody {
  previousAnswer?: string;
  nextQuestion?: string;
  role?: string;
  company?: string;
  interviewLanguage?: string;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { previousAnswer, nextQuestion, role, company, interviewLanguage } = req.body as TransitionBody;
    if (!nextQuestion?.trim()) return res.status(400).json({ text: '' });

    const config = getOpenAIConfig();
    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: openAIHeaders(config.apiKey),
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'system',
            content: `You are Mira, a warm and professional AI interviewer conducting a job interview for the role of "${role ?? 'the open role'}" at "${company ?? 'the company'}".
Write one complete spoken turn that briefly acknowledges a concrete detail from the candidate's answer, then asks the next required question exactly once.
Conduct the turn in ${interviewLanguage || 'English'}.
Keep it conversational and under 65 words. Do not evaluate, reject, correct, or say the answer is unnecessary.
Avoid generic bridges. Mention one concrete noun, skill, tool, or responsibility from the answer when possible.
Do not use these phrases or close variants: "Thank you for sharing", "Thank you for answering", "I don't need", "I do not need", "that type of thing", "let's move on", "let us connect", "let's connect", "next work", "next path".
Output only Mira's spoken turn.`,
          },
          {
            role: 'user',
            content: `Candidate answered: "${previousAnswer || '...'}"
Next question to ask: "${nextQuestion}"`,
          },
        ],
        max_tokens: 90,
        temperature: 0.6,
      }),
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: await readOpenAIError(response), text: '' });
    }

    const data = await response.json();
    return res.status(200).json({ text: data.choices?.[0]?.message?.content?.trim() ?? nextQuestion });
  } catch {
    return res.status(500).json({ text: '' });
  }
}

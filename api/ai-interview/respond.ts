import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { extractResponseText, getOpenAIConfig, OPENAI_BASE_URL, openAIHeaders, readOpenAIError } from '../_lib/openai.js';

interface GenerateBody {
  prompt?: string;
  json?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body as GenerateBody;
    const prompt = body.prompt?.trim();
    if (!prompt) return res.status(400).json({ error: 'No prompt provided' });

    const config = getOpenAIConfig();
    const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
      method: 'POST',
      headers: openAIHeaders(config.apiKey),
      body: JSON.stringify({
        model: config.model,
        input: prompt,
        temperature: body.temperature ?? 0.55,
        max_output_tokens: body.maxOutputTokens ?? 1200,
        ...(body.json ? { text: { format: { type: 'json_object' } } } : {}),
      }),
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: await readOpenAIError(response) });
    }

    const data = await response.json();
    const text = extractResponseText(data);
    if (!text) return res.status(502).json({ error: 'Empty response from OpenAI.' });

    return res.status(200).json({ text });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'AI response generation failed',
    });
  }
}

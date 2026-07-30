const OPENAI_BASE_URL = 'https://api.openai.com/v1';
const OPENAI_TEXT_MODEL = 'gpt-4o-mini';

export class OpenAIConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OpenAIConfigError';
  }
}

export function getOpenAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new OpenAIConfigError('OPENAI_API_KEY is not configured in this deployment.');
  }

  return {
    apiKey,
    model: OPENAI_TEXT_MODEL,
    realtimeModel: process.env.OPENAI_REALTIME_MODEL || 'gpt-4o-realtime-preview-2024-12-17',
    ttsModel: process.env.OPENAI_TTS_MODEL || 'tts-1',
    transcriptionModel: process.env.OPENAI_TRANSCRIPTION_MODEL || 'whisper-1',
  };
}

export function openAIHeaders(apiKey: string, contentType = 'application/json') {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': contentType,
  };
}

export function extractResponseText(data: unknown) {
  if (!data || typeof data !== 'object') return '';
  const responseData = data as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ type?: string; text?: unknown }> }>;
  };

  if (typeof responseData.output_text === 'string') return responseData.output_text.trim();

  for (const item of responseData.output ?? []) {
    for (const part of item.content ?? []) {
      if (part.type === 'output_text' && typeof part.text === 'string') return part.text.trim();
      if (typeof part.text === 'string') return part.text.trim();
    }
  }

  return '';
}

export async function readOpenAIError(response: Response) {
  const raw = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    return parsed.error?.message || raw || `OpenAI request failed with ${response.status}`;
  } catch {
    return raw || `OpenAI request failed with ${response.status}`;
  }
}

export { OPENAI_BASE_URL, OPENAI_TEXT_MODEL };

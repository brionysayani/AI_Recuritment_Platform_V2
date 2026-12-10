import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getOpenAIConfig, OPENAI_BASE_URL, OpenAIConfigError, openAIHeaders, readOpenAIError } from './_lib/openai.js';
import { Buffer } from 'node:buffer';

interface TtsBody {
  text?: string;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    let cleanText = '';
    
    // Safely parse the body regardless of Vercel's bodyParser config
    if (req.body && typeof req.body === 'object' && 'text' in (req.body as Record<string, unknown>)) {
      cleanText = ((req.body as TtsBody).text || '').trim();
    } else if (typeof req.body === 'string') {
      try {
        cleanText = (JSON.parse(req.body).text || '').trim();
      } catch {
        cleanText = '';
      }
    } else {
      // Stream fallback
      const chunks: Buffer[] = [];
      await new Promise<void>((resolve, reject) => {
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => resolve());
        req.on('error', reject);
      });
      const bodyStr = Buffer.concat(chunks).toString('utf-8');
      try {
        cleanText = (JSON.parse(bodyStr).text || '').trim();
      } catch {
        cleanText = '';
      }
    }

    if (!cleanText) return res.status(400).json({ error: 'No text provided' });

    const config = getOpenAIConfig();
    const response = await fetch(`${OPENAI_BASE_URL}/audio/speech`, {
      method: 'POST',
      headers: openAIHeaders(config.apiKey),
      body: JSON.stringify({
        model: config.ttsModel,
        voice: process.env.OPENAI_TTS_VOICE || 'shimmer',
        input: cleanText,
        response_format: 'mp3',
        speed: 0.95,
      }),
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: await readOpenAIError(response) });
    }

    const audio = Buffer.from(await response.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', audio.length.toString());
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(audio);
  } catch (error) {
    console.error('TTS handler error:', error);
    if (error instanceof OpenAIConfigError) {
      return res.status(500).json({
        code: 'OPENAI_CONFIG_MISSING',
        error: error.message,
      });
    }
    return res.status(500).json({
      code: 'TTS_FAILED',
      error: error instanceof Error ? error.message : 'Text-to-speech failed',
    });
  }
}

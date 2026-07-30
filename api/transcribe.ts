import { Buffer } from 'node:buffer';
import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getOpenAIConfig, OPENAI_BASE_URL, OpenAIConfigError, readOpenAIError } from './_lib/openai.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

function collectRequestBody(req: ApiRequest) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function extractBoundary(contentType: string) {
  return contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[1] ?? contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[2];
}

function extractAudioFile(body: Buffer, boundary: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`);
  const headerSeparator = Buffer.from('\r\n\r\n');
  let cursor = 0;

  while (cursor < body.length) {
    const boundaryStart = body.indexOf(boundaryBuffer, cursor);
    if (boundaryStart === -1) break;
    const partStart = boundaryStart + boundaryBuffer.length;
    const nextBoundary = body.indexOf(boundaryBuffer, partStart);
    if (nextBoundary === -1) break;

    let part = body.subarray(partStart, nextBoundary);
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2);
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2);

    const headerEnd = part.indexOf(headerSeparator);
    if (headerEnd === -1) {
      cursor = nextBoundary;
      continue;
    }

    const headers = part.subarray(0, headerEnd).toString('utf8');
    if (!headers.includes('name="audio"')) {
      cursor = nextBoundary;
      continue;
    }

    const fileName = headers.match(/filename="([^"]+)"/i)?.[1] || 'answer.webm';
    const fileType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || 'audio/webm';
    let content = part.subarray(headerEnd + headerSeparator.length);
    if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2);

    return {
      fileName,
      fileType,
      buffer: content,
    };
  }

  return null;
}

function extractTextField(body: Buffer, boundary: string, fieldName: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`);
  const headerSeparator = Buffer.from('\r\n\r\n');
  let cursor = 0;

  while (cursor < body.length) {
    const boundaryStart = body.indexOf(boundaryBuffer, cursor);
    if (boundaryStart === -1) break;
    const partStart = boundaryStart + boundaryBuffer.length;
    const nextBoundary = body.indexOf(boundaryBuffer, partStart);
    if (nextBoundary === -1) break;

    let part = body.subarray(partStart, nextBoundary);
    if (part.subarray(0, 2).toString() === '\r\n') part = part.subarray(2);
    if (part.subarray(-2).toString() === '\r\n') part = part.subarray(0, -2);

    const headerEnd = part.indexOf(headerSeparator);
    if (headerEnd === -1) {
      cursor = nextBoundary;
      continue;
    }

    const headers = part.subarray(0, headerEnd).toString('utf8');
    if (!headers.includes(`name="${fieldName}"`)) {
      cursor = nextBoundary;
      continue;
    }

    return part.subarray(headerEnd + headerSeparator.length).toString('utf8').trim();
  }

  return '';
}

function buildMultipartPayload(fields: Record<string, string>, file: { buffer: Buffer, fileName: string, fileType: string }) {
  const boundary = `----WebKitFormBoundary${Math.random().toString(36).substring(2)}`;
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    chunks.push(Buffer.from(`Content-Disposition: form-data; name="${key}"\r\n\r\n`));
    chunks.push(Buffer.from(`${value}\r\n`));
  }

  chunks.push(Buffer.from(`--${boundary}\r\n`));
  chunks.push(Buffer.from(`Content-Disposition: form-data; name="file"; filename="${file.fileName}"\r\n`));
  chunks.push(Buffer.from(`Content-Type: ${file.fileType}\r\n\r\n`));
  chunks.push(file.buffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  return { boundary, buffer: Buffer.concat(chunks) };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const contentType = req.headers['content-type'];
    if (!contentType?.includes('multipart/form-data')) {
      return res.status(400).json({ error: 'Expected multipart/form-data audio upload' });
    }

    const configValues = getOpenAIConfig();
    const body = await collectRequestBody(req);
    const incomingBoundary = extractBoundary(contentType);
    if (!incomingBoundary) return res.status(400).json({ error: 'Missing multipart boundary' });

    const audioFile = extractAudioFile(body, incomingBoundary);
    if (!audioFile) return res.status(400).json({ error: 'No audio file' });
    const language = extractTextField(body, incomingBoundary, 'language');

    const fields: Record<string, string> = {
      model: configValues.transcriptionModel,
      response_format: 'json',
    };
    if (language) fields.language = language;

    const payload = buildMultipartPayload(fields, audioFile);

    const response = await fetch(`${OPENAI_BASE_URL}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${configValues.apiKey}`,
        'Content-Type': `multipart/form-data; boundary=${payload.boundary}`,
      },
      body: payload.buffer,
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: await readOpenAIError(response) });
    }

    const data = await response.json();
    return res.status(200).json({ transcript: data.text ?? '' });
  } catch (error) {
    console.error('Transcription error:', error);
    if (error instanceof OpenAIConfigError) {
      return res.status(500).json({
        code: 'OPENAI_CONFIG_MISSING',
        error: error.message,
      });
    }
    return res.status(500).json({
      code: 'TRANSCRIPTION_FAILED',
      error: error instanceof Error ? error.message : 'Transcription failed',
    });
  }
}

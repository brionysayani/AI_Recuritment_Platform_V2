import { createClient } from '@supabase/supabase-js';
import { Buffer } from 'node:buffer';
import type { ApiRequest, ApiResponse } from './_lib/http.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const BUCKET = 'ai-interview-recordings';
const MAX_RECORDING_BYTES = 1024 * 1024 * 500;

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

function extractParts(body: Buffer, boundary: string) {
  const boundaryBuffer = Buffer.from(`--${boundary}`);
  const headerSeparator = Buffer.from('\r\n\r\n');
  const fields = new Map<string, string>();
  let file: { fileName: string; fileType: string; buffer: Buffer } | null = null;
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
    const name = headers.match(/name="([^"]+)"/i)?.[1];
    const fileName = headers.match(/filename="([^"]+)"/i)?.[1];
    const fileType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || 'application/octet-stream';
    let content = part.subarray(headerEnd + headerSeparator.length);
    if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2);

    if (name === 'recording' && fileName) {
      file = { fileName, fileType, buffer: content };
    } else if (name) {
      fields.set(name, content.toString('utf8').trim());
    }

    cursor = nextBoundary;
  }

  return { fields, file };
}

function serverSupabase() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Server recording upload is not configured.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const contentType = req.headers['content-type'];
    if (!contentType?.includes('multipart/form-data')) {
      return res.status(400).json({ error: 'Expected multipart/form-data recording upload' });
    }

    const boundary = extractBoundary(contentType);
    if (!boundary) return res.status(400).json({ error: 'Missing multipart boundary' });

    const { fields, file } = extractParts(await collectRequestBody(req), boundary);
    const sessionId = fields.get('sessionId');
    const token = fields.get('token');
    if (!sessionId || !token) return res.status(400).json({ error: 'Missing session validation fields' });
    if (!file?.buffer.length) return res.status(400).json({ error: 'Missing recording file' });
    if (file.buffer.byteLength > MAX_RECORDING_BYTES) return res.status(413).json({ error: 'Recording is too large' });

    const supabase = serverSupabase();
    const { data: invite, error: inviteError } = await supabase
      .from('ai_interview_invites')
      .select('id,status')
      .eq('token', token)
      .maybeSingle();

    if (inviteError) throw inviteError;
    if (!invite || invite.status !== 'Started') return res.status(403).json({ error: 'Interview upload is not allowed for this link' });

    const { data: session, error: sessionError } = await supabase
      .from('ai_interview_sessions')
      .select('id,invite_id,status')
      .eq('id', sessionId)
      .eq('invite_id', invite.id)
      .maybeSingle();

    if (sessionError) throw sessionError;
    if (!session || session.status !== 'Started') return res.status(403).json({ error: 'Interview session is not active' });

    const path = `${sessionId}/${Date.now()}-${file.fileName.replace(/[^\w.-]/g, '_')}`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(path, file.buffer, {
        contentType: file.fileType || 'video/webm',
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) throw uploadError;
    return res.status(200).json({ path });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Recording upload failed',
    });
  }
}

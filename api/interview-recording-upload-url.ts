import { createClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from './_lib/http.js';

const BUCKET = 'ai-interview-recordings';

interface UploadUrlBody {
  sessionId?: string;
  token?: string;
  fileName?: string;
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
    const { sessionId, token, fileName } = req.body as UploadUrlBody;
    if (!sessionId || !token) {
      return res.status(400).json({ error: 'Missing session validation fields' });
    }

    const supabase = serverSupabase();
    const { data: invite, error: inviteError } = await supabase
      .from('ai_interview_invites')
      .select('id,status')
      .eq('token', token)
      .maybeSingle();

    if (inviteError) throw inviteError;
    if (!invite || invite.status !== 'Started') {
      return res.status(403).json({ error: 'Interview upload is not allowed for this link' });
    }

    const { data: session, error: sessionError } = await supabase
      .from('ai_interview_sessions')
      .select('id,invite_id,status')
      .eq('id', sessionId)
      .eq('invite_id', invite.id)
      .maybeSingle();

    if (sessionError) throw sessionError;
    if (!session || session.status !== 'Started') {
      return res.status(403).json({ error: 'Interview session is not active' });
    }

    const safeFileName = (fileName || 'interview.webm').replace(/[^\w.-]/g, '_');
    const path = `${sessionId}/${Date.now()}-${safeFileName}`;
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(path, { upsert: true });

    if (error) throw error;
    return res.status(200).json({ path, token: data.token });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Could not prepare recording upload',
    });
  }
}

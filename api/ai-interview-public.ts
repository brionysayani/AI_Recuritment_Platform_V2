import { createClient } from '@supabase/supabase-js';
import { Buffer } from 'node:buffer';
import type { ApiRequest, ApiResponse } from './_lib/http.js';

type JsonObject = Record<string, unknown>;

function serverSupabase() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Server interview access is not configured.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function collectRequestBody(req: ApiRequest) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req: ApiRequest): Promise<JsonObject> {
  if (req.body && typeof req.body === 'object') return req.body as JsonObject;
  const body = await collectRequestBody(req);
  if (!body.length) return {};
  const parsed = JSON.parse(body.toString('utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.');
  }
  return parsed as JsonObject;
}

function assertString(value: unknown, field: string) {
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`Missing ${field}`), { statusCode: 400 });
  }
  return value.trim();
}

function isExpired(dateString: unknown) {
  return typeof dateString === 'string' && new Date(dateString).getTime() < Date.now();
}

async function findInviteByToken(supabase: ReturnType<typeof serverSupabase>, token: string) {
  const { data: invite, error } = await supabase
    .from('ai_interview_invites')
    .select('*')
    .eq('token', token)
    .maybeSingle();

  if (error) throw error;
  if (!invite) throw Object.assign(new Error('This interview link is invalid or has expired.'), { statusCode: 404 });
  if (invite.status === 'Cancelled') {
    throw Object.assign(new Error('This interview link has been cancelled. Please contact the hiring team for a new link.'), { statusCode: 403 });
  }
  if (invite.status === 'Expired' || isExpired(invite.expires_at)) {
    throw Object.assign(new Error('This interview link has expired. Please contact the hiring team for a new link.'), { statusCode: 410 });
  }

  return invite as JsonObject;
}

async function loadContext(supabase: ReturnType<typeof serverSupabase>, token: string) {
  const invite = await findInviteByToken(supabase, token);
  const inviteId = assertString(invite.id, 'invite id');

  const [candidateResult, projectResult, cvResult, setResult, sessionResult] = await Promise.all([
    supabase.from('candidates').select('*').eq('id', invite.candidate_id).single(),
    supabase.from('hiring_projects').select('*').eq('id', invite.hiring_project_id).single(),
    typeof invite.cv_evaluation_id === 'string'
      ? supabase.from('cv_evaluations').select('*').eq('id', invite.cv_evaluation_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    typeof invite.interview_set_id === 'string'
      ? supabase.from('ai_interview_sets').select('*').eq('id', invite.interview_set_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('ai_interview_sessions')
      .select('*')
      .eq('invite_id', inviteId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (candidateResult.error) throw candidateResult.error;
  if (projectResult.error) throw projectResult.error;
  if (cvResult.error) throw cvResult.error;
  if (setResult.error) throw setResult.error;
  if (sessionResult.error) throw sessionResult.error;

  const [{ data: questions, error: questionsError }, { data: messages, error: messagesError }] = await Promise.all([
    typeof invite.interview_set_id === 'string'
      ? supabase
        .from('ai_interview_questions')
        .select('*')
        .eq('interview_set_id', invite.interview_set_id)
        .order('position', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    sessionResult.data?.id
      ? supabase
        .from('ai_interview_messages')
        .select('*')
        .eq('session_id', sessionResult.data.id)
        .order('sequence', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (questionsError) throw questionsError;
  if (messagesError) throw messagesError;

  return {
    invite,
    candidate: candidateResult.data,
    project: projectResult.data,
    cvEvaluation: cvResult.data,
    interviewSet: setResult.data,
    questions: questions ?? [],
    session: sessionResult.data,
    messages: messages ?? [],
  };
}

async function ensureSession(supabase: ReturnType<typeof serverSupabase>, token: string) {
  const invite = await findInviteByToken(supabase, token);
  const inviteId = assertString(invite.id, 'invite id');
  const now = new Date().toISOString();

  const { data: existing, error: existingError } = await supabase
    .from('ai_interview_sessions')
    .select('*')
    .eq('invite_id', inviteId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingError) throw existingError;
  if (existing) return existing;

  const { data: session, error: sessionError } = await supabase
    .from('ai_interview_sessions')
    .insert({
      invite_id: inviteId,
      candidate_id: invite.candidate_id,
      hiring_project_id: invite.hiring_project_id,
      status: 'Started',
      started_at: now,
    })
    .select('*')
    .single();

  if (sessionError) throw sessionError;

  const { error: inviteError } = await supabase
    .from('ai_interview_invites')
    .update({ status: 'Started', started_at: now, updated_at: now })
    .eq('id', inviteId);

  if (inviteError) throw inviteError;
  return session;
}

async function validateSession(supabase: ReturnType<typeof serverSupabase>, token: string, sessionId: string) {
  const invite = await findInviteByToken(supabase, token);
  const inviteId = assertString(invite.id, 'invite id');
  const { data: session, error } = await supabase
    .from('ai_interview_sessions')
    .select('*')
    .eq('id', sessionId)
    .eq('invite_id', inviteId)
    .maybeSingle();

  if (error) throw error;
  if (!session) throw Object.assign(new Error('Interview session was not found for this link.'), { statusCode: 404 });
  return { invite, session };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const action = assertString(body.action, 'action');
    const token = assertString(body.token, 'token');
    const supabase = serverSupabase();

    if (action === 'context') {
      return res.status(200).json(await loadContext(supabase, token));
    }

    if (action === 'start') {
      return res.status(200).json({ session: await ensureSession(supabase, token) });
    }

    if (action === 'message') {
      const sessionId = assertString(body.session_id, 'session_id');
      await validateSession(supabase, token, sessionId);
      const role = assertString(body.role, 'role');
      if (!['ai', 'candidate', 'system'].includes(role)) {
        return res.status(400).json({ error: 'Invalid message role' });
      }

      const { data, error } = await supabase
        .from('ai_interview_messages')
        .insert({
          session_id: sessionId,
          role,
          content: assertString(body.content, 'content'),
          question_id: typeof body.question_id === 'string' ? body.question_id : null,
          sequence: Number(body.sequence) || 0,
        })
        .select('*')
        .single();

      if (error) throw error;
      return res.status(200).json({ message: data });
    }

    if (action === 'incomplete') {
      const sessionId = assertString(body.sessionId, 'sessionId');
      const { invite } = await validateSession(supabase, token, sessionId);
      const now = new Date().toISOString();

      const [{ error: sessionError }, { error: inviteError }] = await Promise.all([
        supabase
          .from('ai_interview_sessions')
          .update({
            status: 'Failed',
            transcript: typeof body.transcript === 'string' ? body.transcript : null,
            completed_at: now,
            updated_at: now,
          })
          .eq('id', sessionId),
        supabase
          .from('ai_interview_invites')
          .update({ status: 'Cancelled', completed_at: now, updated_at: now })
          .eq('id', invite.id),
      ]);

      if (sessionError) throw sessionError;
      if (inviteError) throw inviteError;
      return res.status(200).json({ ok: true });
    }

    if (action === 'complete') {
      const sessionId = assertString(body.sessionId, 'sessionId');
      const { invite } = await validateSession(supabase, token, sessionId);
      const now = new Date().toISOString();

      const [{ error: sessionError }, { error: inviteError }] = await Promise.all([
        supabase
          .from('ai_interview_sessions')
          .update({
            status: 'Completed',
            recording_url: typeof body.recordingUrl === 'string' ? body.recordingUrl : null,
            transcript: typeof body.transcript === 'string' ? body.transcript : '',
            analysis: body.analysis ?? null,
            overall_score: Number((body.analysis as JsonObject | undefined)?.overallScore) || 0,
            recommendation: (body.analysis as JsonObject | undefined)?.recommendation ?? null,
            completed_at: now,
            updated_at: now,
          })
          .eq('id', sessionId),
        supabase
          .from('ai_interview_invites')
          .update({ status: 'Completed', completed_at: now, updated_at: now })
          .eq('id', invite.id),
      ]);

      if (sessionError) throw sessionError;
      if (inviteError) throw inviteError;
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unsupported action' });
  } catch (error) {
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : 500;
    return res.status(statusCode).json({
      error: error instanceof Error ? error.message : 'Interview request failed',
    });
  }
}

import { createClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from './_lib/http.js';

type DbRecord = Record<string, unknown> & { id: string };

function serverSupabase() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Server Retell call log access is not configured.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function bearerToken(req: ApiRequest) {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function uniqueIds(ids: Array<unknown>) {
  return Array.from(new Set(ids.filter((id): id is string => typeof id === 'string' && Boolean(id))));
}

async function fetchRecordsByIds<T extends DbRecord>(
  supabase: ReturnType<typeof serverSupabase>,
  table: string,
  ids: Array<unknown>,
) {
  const recordIds = uniqueIds(ids);
  if (recordIds.length === 0) return new Map<string, T>();

  const { data, error } = await supabase
    .from(table)
    .select('*')
    .in('id', recordIds);

  if (error) throw error;
  return new Map(((data ?? []) as T[]).map((record) => [record.id, record]));
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: 'Missing authenticated session.' });

    const supabase = serverSupabase();
    const { data: userResult, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userResult.user) {
      return res.status(401).json({ error: 'Invalid authenticated session.' });
    }

    const { data: logs, error: logsError } = await supabase
      .from('retell_call_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300);

    if (logsError) throw logsError;

    const callLogs = (logs ?? []) as DbRecord[];
    const [candidatesById, evaluationsById, invitesById] = await Promise.all([
      fetchRecordsByIds<DbRecord>(supabase, 'candidates', callLogs.map((row) => row.candidate_id)),
      fetchRecordsByIds<DbRecord>(supabase, 'cv_evaluations', callLogs.map((row) => row.cv_evaluation_id)),
      fetchRecordsByIds<DbRecord>(supabase, 'ai_interview_invites', callLogs.map((row) => row.invite_id)),
    ]);

    const rowsWithContext = callLogs.map((row) => {
      const cvEvaluation = evaluationsById.get(String(row.cv_evaluation_id ?? '')) ?? null;
      const invite = invitesById.get(String(row.invite_id ?? '')) ?? null;
      const candidateId = row.candidate_id ?? cvEvaluation?.candidate_id ?? invite?.candidate_id;

      return {
        ...row,
        candidate: candidatesById.get(String(candidateId ?? '')) ?? null,
        cv_evaluation: cvEvaluation,
        invite,
      };
    });

    const projectsById = await fetchRecordsByIds<DbRecord>(
      supabase,
      'hiring_projects',
      rowsWithContext.map((row) => row.cv_evaluation?.hiring_project_id ?? row.invite?.hiring_project_id),
    );

    const rows = rowsWithContext.map((row) => ({
      ...row,
      hiring_project: projectsById.get(String(row.cv_evaluation?.hiring_project_id ?? row.invite?.hiring_project_id ?? '')) ?? null,
    }));

    return res.status(200).json({ rows });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Could not load Retell call logs.',
    });
  }
}

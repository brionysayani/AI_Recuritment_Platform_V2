import { supabase } from '../lib/supabase';
import type {
  AiInterviewInvite,
  Candidate,
  CvEvaluation,
  HiringProject,
  RetellCallLog,
  RetellCallStatus,
} from '../types/database';

export interface RetellCallLogRow extends RetellCallLog {
  candidate?: Candidate | null;
  cv_evaluation?: CvEvaluation | null;
  invite?: AiInterviewInvite | null;
  hiring_project?: HiringProject | null;
}

export interface RetellCallingStats {
  total: number;
  inProgress: number;
  completed: number;
  failed: number;
  noAnswer: number;
  averageDurationSeconds: number;
  interested: number;
  availabilityConfirmed: number;
}

export function normalizeCallStatus(status: RetellCallStatus | string | null | undefined) {
  if (!status) return 'Unknown';
  if (status === 'ended') return 'Completed';
  if (status === 'not_connected') return 'No Answer';
  if (status === 'error') return 'Failed';
  return status;
}

export function formatCallDuration(seconds: number | null | undefined) {
  if (!seconds || seconds <= 0) return '-';
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes === 0) return `${remainder}s`;
  return `${minutes}m ${remainder.toString().padStart(2, '0')}s`;
}

export async function fetchRetellCallLogs(): Promise<RetellCallLogRow[]> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;

  const token = sessionData.session?.access_token;
  if (!token) throw new Error('You must be logged in to view Retell call logs.');

  const response = await fetch('/api/retell-call-logs', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const payload = await response.json().catch(() => ({})) as { rows?: RetellCallLogRow[]; error?: string };
  if (!response.ok) {
    throw new Error(payload.error || 'Failed to load Retell call logs.');
  }

  return payload.rows ?? [];
}

export function buildRetellCallingStats(calls: RetellCallLogRow[]): RetellCallingStats {
  const completedCalls = calls.filter((call) => normalizeCallStatus(call.call_status) === 'Completed');
  const durationValues = completedCalls
    .map((call) => call.call_duration_seconds ?? 0)
    .filter((duration) => duration > 0);

  return {
    total: calls.length,
    inProgress: calls.filter((call) => normalizeCallStatus(call.call_status) === 'In Progress').length,
    completed: completedCalls.length,
    failed: calls.filter((call) => normalizeCallStatus(call.call_status) === 'Failed').length,
    noAnswer: calls.filter((call) => normalizeCallStatus(call.call_status) === 'No Answer').length,
    averageDurationSeconds: durationValues.length
      ? Math.round(durationValues.reduce((sum, duration) => sum + duration, 0) / durationValues.length)
      : 0,
    interested: calls.filter((call) => /high|interested|yes|positive/i.test(call.candidate_interest_level ?? '')).length,
    availabilityConfirmed: calls.filter((call) => call.availability_confirmed === true).length,
  };
}

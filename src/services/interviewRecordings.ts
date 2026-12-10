import { isDemoMode, supabase } from '../lib/supabase';
import { demoInterviewCandidate, demoInterviewMessages, demoInterviewProject, demoInterviewInvite, demoInterviewSession, demoInterviewSet } from '../data/demoInterviewData';
import type {
  AiInterviewSession,
  AiInterviewMessage,
  AiInterviewInvite,
  Candidate,
  CvEvaluation,
  HiringProject,
  AiInterviewSet,
} from '../types/database';

type InterviewRecordingInvite = AiInterviewInvite & {
  candidate?: Candidate | null;
  cv_evaluation?: CvEvaluation | null;
  interview_set?: AiInterviewSet | null;
};

export interface InterviewRecordingRow extends AiInterviewSession {
  candidate?: Candidate | null;
  hiring_project?: HiringProject | null;
  invite?: InterviewRecordingInvite | null;
  messages?: AiInterviewMessage[];
}

const RECORDING_SELECT = `
  *,
  candidate:candidates (*),
  hiring_project:hiring_projects (*),
  invite:ai_interview_invites (
    *,
    candidate:candidates (*),
    cv_evaluation:cv_evaluations (*),
    interview_set:ai_interview_sets (*)
  )
`;

export function getInterviewRecordingCandidateName(session: InterviewRecordingRow): string {
  return (
    session.candidate?.full_name ||
    session.invite?.candidate?.full_name ||
    session.invite?.cv_evaluation?.parsed_name ||
    session.invite?.cv_evaluation?.parsed_email ||
    (session.candidate_id ? `Candidate ${session.candidate_id.slice(0, 8)}` : 'Unknown Candidate')
  );
}

export function getInterviewRecordingProjectTitle(session: InterviewRecordingRow): string {
  return session.hiring_project?.title || 'Unknown Project';
}

/**
 * Fetch all completed interview sessions for a specific hiring project
 */
export async function fetchProjectInterviewRecordings(projectId: string): Promise<InterviewRecordingRow[]> {
  if (isDemoMode) return projectId === demoInterviewProject.id ? [{ ...demoInterviewSession, candidate: demoInterviewCandidate, hiring_project: demoInterviewProject, invite: { ...demoInterviewInvite, candidate: demoInterviewCandidate, interview_set: demoInterviewSet }, messages: demoInterviewMessages }] : [];
  const { data, error } = await supabase
    .from('ai_interview_sessions')
    .select(RECORDING_SELECT)
    .eq('hiring_project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) throw error;

  const sessions = (data ?? []) as InterviewRecordingRow[];

  // Fetch messages for each session
  const sessionsWithMessages = await Promise.all(
    sessions.map(async (session) => {
      const { data: messages } = await supabase
        .from('ai_interview_messages')
        .select('*')
        .eq('session_id', session.id)
        .order('sequence', { ascending: true });

      return {
        ...session,
        messages: (messages ?? []) as AiInterviewMessage[],
      };
    })
  );

  return sessionsWithMessages;
}

/**
 * Fetch all interview sessions across all projects (for admin/hiring team overview)
 */
export async function fetchAllInterviewRecordings(): Promise<InterviewRecordingRow[]> {
  if (isDemoMode) return [{ ...demoInterviewSession, candidate: demoInterviewCandidate, hiring_project: demoInterviewProject, invite: { ...demoInterviewInvite, candidate: demoInterviewCandidate, interview_set: demoInterviewSet }, messages: demoInterviewMessages }];
  const { data, error } = await supabase
    .from('ai_interview_sessions')
    .select(RECORDING_SELECT)
    .order('created_at', { ascending: false });

  if (error) throw error;

  const sessions = (data ?? []) as InterviewRecordingRow[];

  // Fetch messages for each session
  const sessionsWithMessages = await Promise.all(
    sessions.map(async (session) => {
      const { data: messages } = await supabase
        .from('ai_interview_messages')
        .select('*')
        .eq('session_id', session.id)
        .order('sequence', { ascending: true });

      return {
        ...session,
        messages: (messages ?? []) as AiInterviewMessage[],
      };
    })
  );

  return sessionsWithMessages;
}

/**
 * Fetch a single interview session with all details
 */
export async function fetchInterviewRecordingById(sessionId: string): Promise<InterviewRecordingRow> {
  if (isDemoMode && sessionId === demoInterviewSession.id) return { ...demoInterviewSession, candidate: demoInterviewCandidate, hiring_project: demoInterviewProject, invite: { ...demoInterviewInvite, candidate: demoInterviewCandidate, interview_set: demoInterviewSet }, messages: demoInterviewMessages };
  const { data, error } = await supabase
    .from('ai_interview_sessions')
    .select(RECORDING_SELECT)
    .eq('id', sessionId)
    .single();

  if (error) throw error;

  const session = data as InterviewRecordingRow;

  // Fetch messages
  const { data: messages } = await supabase
    .from('ai_interview_messages')
    .select('*')
    .eq('session_id', session.id)
    .order('sequence', { ascending: true });

  return {
    ...session,
    messages: (messages ?? []) as AiInterviewMessage[],
  };
}

/**
 * Get the signed URL for a recording (if stored in private bucket)
 */
export async function getRecordingSignedUrl(recordingUrl: string): Promise<string> {
  if (!recordingUrl) throw new Error('No recording URL provided');

  let storagePath = recordingUrl;
  if (storagePath.includes('/object/public/ai-interview-recordings/')) {
    storagePath = storagePath.split('/object/public/ai-interview-recordings/')[1];
  } else if (storagePath.includes('/object/sign/ai-interview-recordings/')) {
    storagePath = storagePath.split('/object/sign/ai-interview-recordings/')[1].split('?')[0];
  }

  const { data, error } = await supabase.storage
    .from('ai-interview-recordings')
    .createSignedUrl(storagePath, 3600);

  if (error) throw error;
  return data.signedUrl;
}

/**
 * Download transcript as text file
 */
export function downloadTranscript(session: InterviewRecordingRow): void {
  const transcript = session.transcript || 'No transcript available';
  const blob = new Blob([transcript], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `interview-transcript-${getInterviewRecordingCandidateName(session)}-${new Date(session.created_at).toISOString().split('T')[0]}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Export interview data as JSON
 */
export function exportInterviewData(session: InterviewRecordingRow): void {
  const data = {
    session_id: session.id,
    candidate: session.candidate ?? session.invite?.candidate ?? null,
    candidate_name: getInterviewRecordingCandidateName(session),
    project: session.hiring_project,
    status: session.status,
    overall_score: session.overall_score,
    recommendation: session.recommendation,
    analysis: session.analysis,
    transcript: session.transcript,
    messages: session.messages,
    started_at: session.started_at,
    completed_at: session.completed_at,
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `interview-data-${getInterviewRecordingCandidateName(session)}-${new Date(session.created_at).toISOString().split('T')[0]}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

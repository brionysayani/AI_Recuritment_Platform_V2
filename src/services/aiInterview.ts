import { isDemoMode, supabase } from '../lib/supabase';
import { demoInterviewCandidate, demoInterviewEvaluation, demoInterviewInvite, demoInterviewMessages, demoInterviewProject, demoInterviewQuestions, demoInterviewSession, demoInterviewSet } from '../data/demoInterviewData';
import type {
  AiInterviewInvite,
  AiInterviewMessage,
  AiInterviewQuestion,
  AiInterviewRecommendation,
  AiInterviewSession,
  AiInterviewSet,
  Candidate,
  CvEvaluation,
  HiringProject,
  InterviewAnalysis,
} from '../types/database';

const DEFAULT_QUESTIONS = [
  {
    question_text: 'Please introduce yourself and summarize the most relevant experience you bring for this role.',
    question_type: 'intro',
    position: 1,
    expected_signal: 'Clear career summary, relevance to role, confidence, and communication.',
  },
  {
    question_text: 'Walk me through one project or responsibility from your resume that best matches this job description.',
    question_type: 'experience',
    position: 2,
    expected_signal: 'Evidence of hands-on ownership, measurable outcomes, and resume authenticity.',
  },
  {
    question_text: 'Which required skills for this role are your strongest, and where would you need support or ramp-up time?',
    question_type: 'role_fit',
    position: 3,
    expected_signal: 'Self-awareness, skill alignment, and honesty about gaps.',
  },
  {
    question_text: 'Tell me about a time you handled a difficult stakeholder, deadline, or ambiguity.',
    question_type: 'behavioral',
    position: 4,
    expected_signal: 'Problem solving, collaboration, resilience, and structured thinking.',
  },
  {
    question_text: 'Why are you interested in this role, and what would make you successful in the first 90 days?',
    question_type: 'closing',
    position: 5,
    expected_signal: 'Motivation, role clarity, and practical success plan.',
  },
] as const;

export interface AiInterviewInviteRow extends AiInterviewInvite {
  candidate?: Candidate;
  cv_evaluation?: CvEvaluation | null;
  hiring_project?: HiringProject;
  interview_set?: AiInterviewSet | null;
  session?: AiInterviewSession | null;
}

export interface InterviewCandidateOption {
  evaluation: CvEvaluation;
  candidate: Candidate;
  project: HiringProject;
}

export interface InterviewContext {
  invite: AiInterviewInvite;
  candidate: Candidate;
  project: HiringProject;
  cvEvaluation: CvEvaluation | null;
  interviewSet: AiInterviewSet | null;
  questions: AiInterviewQuestion[];
  messages: AiInterviewMessage[];
  session: AiInterviewSession | null;
}

export type InterviewCompletionStatus = 'completed' | 'incomplete' | 'failed';

export interface OpenAIInterviewTurnInput {
  context: InterviewContext;
  messages: AiInterviewMessage[];
  currentQuestion?: AiInterviewQuestion;
  interviewLanguage?: string;
}

export interface GeneratedInterviewSetDraft {
  name: string;
  description: string;
  duration_minutes: number;
  questions: Array<{
    question_text: string;
    question_type: string;
    expected_signal?: string;
  }>;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

async function callOpenAI(prompt: string, options: { json?: boolean; temperature?: number; maxOutputTokens?: number } = {}) {
  const errors: string[] = [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch('/api/ai-interview/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          json: options.json,
          temperature: options.temperature,
          maxOutputTokens: options.maxOutputTokens,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = typeof data?.error === 'string' ? data.error : `HTTP ${response.status} ${response.statusText}`;
        errors.push(message);
        if (response.status === 401 || response.status === 403 || response.status === 500) throw new Error(message);
        await sleep(Math.min(800 * 2 ** attempt, 4000));
        continue;
      }

      if (typeof data?.text !== 'string' || !data.text.trim()) throw new Error('Empty response from OpenAI.');
      return data.text.trim();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown OpenAI error';
      errors.push(message);
      if (/api key|invalid key|billing|quota|insufficient_quota|permission/i.test(message)) throw new Error(message);
      if (attempt < 2) await sleep(Math.min(800 * 2 ** attempt, 4000));
    }
  }

  throw new Error(`Unable to reach OpenAI right now. ${errors.at(-1) ?? ''}`.trim());
}

function parseJson<T>(raw: string, fallback: T): T {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  try {
    return JSON.parse(match ? match[0] : cleaned) as T;
  } catch {
    return fallback;
  }
}

const TRANSITION_TIMEOUT_MS = 3500;

export function buildOpeningInterviewTurn(candidateName: string, roleTitle: string, firstQuestion: string) {
  const firstName = candidateName.trim().split(/\s+/)[0] || 'there';
  const role = roleTitle.trim() || 'this role';

  if (!firstQuestion.trim()) {
    return `Hi ${firstName}, welcome to your AI interview for ${role}. We will keep this conversational and ask one question at a time. To begin, could you introduce yourself and share the experience most relevant to this role?`;
  }

  return `Hi ${firstName}, welcome to your AI interview for ${role}. We will keep this conversational and ask one question at a time. To begin, ${firstQuestion}`;
}

function buildToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function buildInviteUrl(token: string) {
  return `${window.location.origin}/ai-interview/invite/${token}`;
}

function isExpired(dateString: string | null) {
  return Boolean(dateString && new Date(dateString).getTime() < Date.now());
}

async function publicInterviewRequest<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/ai-interview-public', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Interview request failed (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

type EvaluationWithProject = CvEvaluation & {
  hiring_project?: HiringProject | null;
};

function candidateFromEvaluation(evaluation: CvEvaluation): Candidate | null {
  if (!evaluation.candidate_id) return null;

  const createdAt = evaluation.applied_at || evaluation.created_at || new Date().toISOString();
  return {
    id: evaluation.candidate_id,
    full_name: evaluation.parsed_name || evaluation.parsed_email || `Candidate ${evaluation.candidate_id.slice(0, 8)}`,
    email: evaluation.parsed_email || 'No email captured',
    phone: evaluation.parsed_phone,
    linkedin_url: null,
    location: evaluation.parsed_location,
    fingerprint: null,
    created_at: createdAt,
    updated_at: evaluation.updated_at || createdAt,
  };
}

export async function fetchAiInterviewInvites(): Promise<AiInterviewInviteRow[]> {
  if (isDemoMode) {
    const stored = localStorage.getItem('ai-recruit-demo-invites');
    const invites = stored ? JSON.parse(stored) as AiInterviewInvite[] : [demoInterviewInvite];
    return invites.map((invite) => ({ ...invite,
      candidate: invite.candidate_id === demoInterviewCandidate.id ? demoInterviewCandidate : undefined,
      cv_evaluation: invite.cv_evaluation_id === demoInterviewEvaluation.id ? demoInterviewEvaluation : null,
      hiring_project: invite.hiring_project_id === demoInterviewProject.id ? demoInterviewProject : undefined,
      interview_set: invite.interview_set_id === demoInterviewSet.id ? demoInterviewSet : null,
      session: invite.id === demoInterviewInvite.id ? demoInterviewSession : null,
    }));
  }
  const { data, error } = await supabase
    .from('ai_interview_invites')
    .select(`
      *,
      candidate:candidates (*),
      cv_evaluation:cv_evaluations (*),
      hiring_project:hiring_projects (*),
      interview_set:ai_interview_sets (*)
    `)
    .order('created_at', { ascending: false });

  if (error) throw error;

  const rows = (data ?? []) as AiInterviewInviteRow[];
  const withSessions = await Promise.all(
    rows.map(async (row) => {
      const { data: session } = await supabase
        .from('ai_interview_sessions')
        .select('*')
        .eq('invite_id', row.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      return { ...row, session: (session as AiInterviewSession | null) ?? null };
    })
  );

  return withSessions;
}

export async function fetchAiInterviewSets(projectId?: string, options: { includeArchived?: boolean } = {}): Promise<Array<AiInterviewSet & { questions: AiInterviewQuestion[] }>> {
  if (isDemoMode) {
    if (projectId && projectId !== demoInterviewSet.hiring_project_id) return [];
    return [{ ...demoInterviewSet, questions: demoInterviewQuestions }];
  }
  let query = supabase
    .from('ai_interview_sets')
    .select('*')
    .order('created_at', { ascending: false });

  if (projectId) query = query.eq('hiring_project_id', projectId);
  if (!options.includeArchived) query = query.neq('status', 'Archived');

  const { data, error } = await query;
  if (error) throw error;

  return Promise.all(
    ((data ?? []) as AiInterviewSet[]).map(async (set) => {
      const questions = await fetchQuestionsForSet(set.id);
      return { ...set, questions };
    })
  );
}

export async function fetchInterviewCandidateOptions(): Promise<InterviewCandidateOption[]> {
  if (isDemoMode) {
    // Demo mode intentionally keeps the sample candidate selectable so the
    // invite flow can be demonstrated repeatedly without database cleanup.
    return [{ evaluation: demoInterviewEvaluation, candidate: demoInterviewCandidate, project: demoInterviewProject }];
  }
  const [{ data, error }, { data: inviteRows, error: inviteError }] = await Promise.all([
    supabase
      .from('cv_evaluations')
      .select(`
        *,
        hiring_project:hiring_projects (*)
      `)
      .not('candidate_id', 'is', null)
      .not('hiring_project_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('ai_interview_invites')
      .select('candidate_id, hiring_project_id, cv_evaluation_id, status, expires_at')
      .neq('status', 'Cancelled'),
  ]);

  if (error) throw error;
  if (inviteError) throw inviteError;

  const evaluations = (data ?? []) as EvaluationWithProject[];
  const candidateIds = Array.from(
    new Set(evaluations.map((evaluation) => evaluation.candidate_id).filter((candidateId): candidateId is string => Boolean(candidateId)))
  );
  const candidatesById = new Map<string, Candidate>();

  if (candidateIds.length > 0) {
    const { data: candidates, error: candidateError } = await supabase
      .from('candidates')
      .select('*')
      .in('id', candidateIds);

    if (candidateError) {
      console.warn('Could not read candidate records for interview options; falling back to CV evaluation data:', candidateError);
    } else {
      for (const candidate of (candidates ?? []) as Candidate[]) {
        candidatesById.set(candidate.id, candidate);
      }
    }
  }

  const blockedEvaluationKeys = new Set<string>();
  const blockedCandidateProjectKeys = new Set<string>();
  for (const invite of inviteRows ?? []) {
    const row = invite as Pick<AiInterviewInvite, 'candidate_id' | 'hiring_project_id' | 'cv_evaluation_id' | 'status' | 'expires_at'>;
    if (row.status === 'Expired' || isExpired(row.expires_at)) continue;
    blockedCandidateProjectKeys.add(`${row.candidate_id}:${row.hiring_project_id}`);
    if (row.cv_evaluation_id) {
      blockedEvaluationKeys.add(`${row.candidate_id}:${row.hiring_project_id}:${row.cv_evaluation_id}`);
    }
  }

  const unique = new Map<string, InterviewCandidateOption>();
  for (const evaluation of evaluations) {
    if (!evaluation.hiring_project || !evaluation.candidate_id || !evaluation.hiring_project_id) continue;

    const key = `${evaluation.candidate_id}:${evaluation.hiring_project_id}`;
    const evaluationKey = `${evaluation.candidate_id}:${evaluation.hiring_project_id}:${evaluation.id}`;
    if (blockedCandidateProjectKeys.has(key) || blockedEvaluationKeys.has(evaluationKey)) continue;
    if (!unique.has(key)) {
      const candidate = candidatesById.get(evaluation.candidate_id) ?? candidateFromEvaluation(evaluation);
      if (!candidate) continue;

      unique.set(key, {
        evaluation,
        candidate,
        project: evaluation.hiring_project,
      });
    }
  }

  return Array.from(unique.values());
}

export async function fetchQuestionsForSet(setId: string): Promise<AiInterviewQuestion[]> {
  if (isDemoMode) return setId === demoInterviewSet.id ? demoInterviewQuestions : [];
  const { data, error } = await supabase
    .from('ai_interview_questions')
    .select('*')
    .eq('interview_set_id', setId)
    .order('position', { ascending: true });

  if (error) throw error;
  return (data ?? []) as AiInterviewQuestion[];
}

export async function ensureDefaultInterviewSet(project: HiringProject): Promise<AiInterviewSet> {
  if (isDemoMode) return { ...demoInterviewSet, hiring_project_id: project.id };
  const existing = await fetchAiInterviewSets(project.id);
  const active = existing.find((set) => set.status === 'Active');
  if (active) return active;

  const { data: created, error } = await supabase
    .from('ai_interview_sets')
    .insert({
      hiring_project_id: project.id,
      name: `${project.title} AI Interview`,
      description: 'Default adaptive AI interview set generated from the hiring project context.',
      duration_minutes: 30,
      status: 'Active',
    })
    .select('*')
    .single();

  if (error) throw error;

  const set = created as AiInterviewSet;
  const { error: questionError } = await supabase
    .from('ai_interview_questions')
    .insert(DEFAULT_QUESTIONS.map((question) => ({ ...question, interview_set_id: set.id })));

  if (questionError) throw questionError;
  return set;
}

export async function createInterviewSet(input: {
  hiring_project_id: string;
  name: string;
  description?: string;
  duration_minutes: number;
  questions: Array<{ question_text: string; question_type: string; expected_signal?: string }>;
}): Promise<AiInterviewSet> {
  const { data: set, error } = await supabase
    .from('ai_interview_sets')
    .insert({
      hiring_project_id: input.hiring_project_id,
      name: input.name,
      description: input.description || null,
      duration_minutes: input.duration_minutes,
      status: 'Active',
    })
    .select('*')
    .single();

  if (error) throw error;

  const interviewSet = set as AiInterviewSet;
  const cleanQuestions = input.questions
    .map((question, index) => ({
      interview_set_id: interviewSet.id,
      question_text: question.question_text.trim(),
      question_type: question.question_type || 'general',
      expected_signal: question.expected_signal?.trim() || null,
      position: index + 1,
      required: true,
    }))
    .filter((question) => question.question_text);

  if (cleanQuestions.length > 0) {
    const { error: questionError } = await supabase.from('ai_interview_questions').insert(cleanQuestions);
    if (questionError) throw questionError;
  }

  return interviewSet;
}

export async function updateInterviewSet(input: {
  id: string;
  hiring_project_id: string;
  name: string;
  description?: string;
  duration_minutes: number;
  status?: AiInterviewSet['status'];
  questions: Array<{ question_text: string; question_type: string; expected_signal?: string }>;
}): Promise<AiInterviewSet> {
  const { data: activeInvites, error: activeInviteError } = await supabase
    .from('ai_interview_invites')
    .select('id')
    .eq('interview_set_id', input.id)
    .in('status', ['Started', 'Completed'])
    .limit(1);

  if (activeInviteError) throw activeInviteError;
  if (activeInvites?.length) {
    const duplicatedSet = await createInterviewSet({
      hiring_project_id: input.hiring_project_id,
      name: input.name,
      description: input.description,
      duration_minutes: input.duration_minutes,
      questions: input.questions,
    });

    await supabase
      .from('ai_interview_sets')
      .update({ status: 'Archived', updated_at: new Date().toISOString() })
      .eq('id', input.id);

    return duplicatedSet;
  }

  const { data: set, error } = await supabase
    .from('ai_interview_sets')
    .update({
      hiring_project_id: input.hiring_project_id,
      name: input.name,
      description: input.description || null,
      duration_minutes: input.duration_minutes,
      status: input.status ?? 'Active',
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.id)
    .select('*')
    .single();

  if (error) throw error;

  const { error: deleteError } = await supabase
    .from('ai_interview_questions')
    .delete()
    .eq('interview_set_id', input.id);

  if (deleteError) throw deleteError;

  const cleanQuestions = input.questions
    .map((question, index) => ({
      interview_set_id: input.id,
      question_text: question.question_text.trim(),
      question_type: question.question_type || 'general',
      expected_signal: question.expected_signal?.trim() || null,
      position: index + 1,
      required: true,
    }))
    .filter((question) => question.question_text);

  if (cleanQuestions.length > 0) {
    const { error: questionError } = await supabase.from('ai_interview_questions').insert(cleanQuestions);
    if (questionError) throw questionError;
  }

  return set as AiInterviewSet;
}

export async function deleteInterviewSet(setId: string): Promise<{ mode: 'deleted' | 'archived' }> {
  const { data: historicalInvites, error: historicalInviteError } = await supabase
    .from('ai_interview_invites')
    .select('id')
    .eq('interview_set_id', setId)
    .in('status', ['Started', 'Completed'])
    .limit(1);

  if (historicalInviteError) throw historicalInviteError;

  if (historicalInvites?.length) {
    const { error: unlinkError } = await supabase
      .from('ai_interview_invites')
      .update({ interview_set_id: null, updated_at: new Date().toISOString() })
      .eq('interview_set_id', setId)
      .eq('status', 'Not Started');

    if (unlinkError) throw unlinkError;

    const { error } = await supabase
      .from('ai_interview_sets')
      .update({ status: 'Archived', updated_at: new Date().toISOString() })
      .eq('id', setId);

    if (error) throw error;
    return { mode: 'archived' };
  }

  const { error: unlinkError } = await supabase
    .from('ai_interview_invites')
    .update({ interview_set_id: null, updated_at: new Date().toISOString() })
    .eq('interview_set_id', setId)
    .eq('status', 'Not Started');

  if (unlinkError) throw unlinkError;

  const { error } = await supabase
    .from('ai_interview_sets')
    .delete()
    .eq('id', setId);

  if (error) throw error;
  return { mode: 'deleted' };
}

export async function generateRoleBasedInterviewSetDraft(project: HiringProject): Promise<GeneratedInterviewSetDraft> {
  const fallbackQuestions = DEFAULT_QUESTIONS.map((question) => ({
    question_text: question.question_text
      .replace('this role', project.title)
      .replace('this job description', `${project.title} job description`),
    question_type: question.question_type,
    expected_signal: question.expected_signal,
  }));

  const fallback: GeneratedInterviewSetDraft = {
    name: `${project.title} - AI Interview`,
    description: `Structured AI interview set for ${project.title}.`,
    duration_minutes: 20,
    questions: fallbackQuestions,
  };

  const prompt = `You are designing a production hiring interview set. Generate role-specific AI interview questions for this hiring role and return ONLY valid JSON.

Hiring role:
- Title: ${project.title}
- Department: ${project.department ?? 'Not specified'}
- Location: ${project.location ?? 'Not specified'}
- Job Type: ${project.job_type ?? 'Not specified'}
- Required Skills: ${project.required_skills?.join(', ') || 'Not specified'}
- Required Experience: ${project.required_experience_years ?? 0}+ years
- Required Education: ${project.required_education ?? 'Not specified'}
- Description: ${(project.description ?? 'No description provided.').slice(0, 5000)}

Rules:
- Use OpenAI GPT-4o mini style: concise, practical, low-latency interview generation.
- Generate 5 to 7 questions only.
- Questions must be directly relevant to the role, required skills, experience level, and job description.
- Do not include illegal or protected-class questions.
- Do not ask for salary, age, marital status, religion, caste, medical history, or other sensitive personal information.
- Include a mix of introduction, role-fit, experience, skill/technical, behavioral, and closing questions.
- Make every question candidate-friendly, conversational, and clear.
- Do not reveal scoring criteria to the candidate.

Return exactly this JSON shape:
{
  "name": "short interview set name",
  "description": "one sentence description",
  "duration_minutes": 20,
  "questions": [
    {
      "question_text": "question",
      "question_type": "intro|technical|experience|behavioral|role_fit|closing|general",
      "expected_signal": "what the recruiter should evaluate"
    }
  ]
}`;

  try {
    const raw = await callOpenAI(prompt, { json: true, temperature: 0.3, maxOutputTokens: 1600 });
    const parsed = parseJson<GeneratedInterviewSetDraft>(raw, fallback);
    const cleanQuestions = Array.isArray(parsed.questions)
      ? parsed.questions
        .map((question) => ({
          question_text: String(question.question_text ?? '').trim(),
          question_type: String(question.question_type ?? 'general').trim() || 'general',
          expected_signal: question.expected_signal ? String(question.expected_signal).trim() : undefined,
        }))
        .filter((question) => question.question_text)
        .slice(0, 7)
      : [];

    return {
      name: String(parsed.name || fallback.name).trim(),
      description: String(parsed.description || fallback.description).trim(),
      duration_minutes: Math.max(10, Math.min(45, Number(parsed.duration_minutes) || fallback.duration_minutes)),
      questions: cleanQuestions.length >= 3 ? cleanQuestions : fallback.questions,
    };
  } catch (err) {
    console.warn('Role-based interview set generation failed, using fallback:', err);
    return fallback;
  }
}

export async function createInterviewInvite(input: {
  candidate_id: string;
  hiring_project_id: string;
  cv_evaluation_id?: string | null;
  interview_set_id?: string | null;
}): Promise<AiInterviewInvite> {
  if (isDemoMode) {
    const invite: AiInterviewInvite = { ...demoInterviewInvite, id: `demo-invite-${Date.now()}`, token: `demo-${Date.now()}`, candidate_id: input.candidate_id, hiring_project_id: input.hiring_project_id, cv_evaluation_id: input.cv_evaluation_id ?? null, interview_set_id: input.interview_set_id ?? demoInterviewSet.id, status: 'Not Started', sent_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const stored = localStorage.getItem('ai-recruit-demo-invites');
    const invites = stored ? JSON.parse(stored) as AiInterviewInvite[] : [demoInterviewInvite];
    localStorage.setItem('ai-recruit-demo-invites', JSON.stringify([invite, ...invites]));
    return invite;
  }
  let existingQuery = supabase
    .from('ai_interview_invites')
    .select('*')
    .eq('candidate_id', input.candidate_id)
    .eq('hiring_project_id', input.hiring_project_id)
    .neq('status', 'Cancelled');

  existingQuery = input.cv_evaluation_id
    ? existingQuery.eq('cv_evaluation_id', input.cv_evaluation_id)
    : existingQuery.is('cv_evaluation_id', null);

  const { data: existing, error: existingError } = await existingQuery
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingError) throw existingError;

  if (existing) {
    const existingInvite = existing as AiInterviewInvite;
    const requestedSetId = input.interview_set_id ?? null;
    if (existingInvite.status === 'Expired' || isExpired(existingInvite.expires_at)) {
      await supabase
        .from('ai_interview_invites')
        .update({ status: 'Expired', updated_at: new Date().toISOString() })
        .eq('id', existingInvite.id);
    } else {

      if (existingInvite.status === 'Not Started' && existingInvite.interview_set_id !== requestedSetId) {
        const { data: updated, error: updateError } = await supabase
          .from('ai_interview_invites')
          .update({
            interview_set_id: requestedSetId,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingInvite.id)
          .select('*')
          .single();

        if (updateError) throw updateError;
        return updated as AiInterviewInvite;
      }

      return existingInvite;
    }
  }

  const { data, error } = await supabase
    .from('ai_interview_invites')
    .insert({
      token: buildToken(),
      candidate_id: input.candidate_id,
      hiring_project_id: input.hiring_project_id,
      cv_evaluation_id: input.cv_evaluation_id ?? null,
      interview_set_id: input.interview_set_id ?? null,
      status: 'Not Started',
      sent_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as AiInterviewInvite;
}

export async function fetchProjectInvites(projectId: string): Promise<AiInterviewInvite[]> {
  const { data, error } = await supabase
    .from('ai_interview_invites')
    .select('*')
    .eq('hiring_project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as AiInterviewInvite[];
}

export async function fetchInterviewContextByToken(token: string): Promise<InterviewContext> {
  if (isDemoMode && (token === demoInterviewInvite.token || token.startsWith('demo-'))) {
    return { invite: { ...demoInterviewInvite, token }, candidate: demoInterviewCandidate, project: demoInterviewProject, cvEvaluation: demoInterviewEvaluation, interviewSet: demoInterviewSet, questions: demoInterviewQuestions, session: demoInterviewSession, messages: demoInterviewMessages };
  }
  return publicInterviewRequest<InterviewContext>({ action: 'context', token });
}

export async function fetchInterviewContextByTokenFromSupabase(token: string): Promise<InterviewContext> {
  const { data: invite, error: inviteError } = await supabase
    .from('ai_interview_invites')
    .select('*')
    .eq('token', token)
    .maybeSingle();

  if (inviteError) throw inviteError;
  if (!invite) throw new Error('This interview link is invalid or has expired.');

  const interviewInvite = invite as AiInterviewInvite;
  if (interviewInvite.status === 'Cancelled') {
    throw new Error('This interview link has been cancelled. Please contact the hiring team for a new link.');
  }
  if (interviewInvite.status === 'Expired' || isExpired(interviewInvite.expires_at)) {
    throw new Error('This interview link has expired. Please contact the hiring team for a new link.');
  }

  const [candidateResult, projectResult, cvResult, setResult, sessionResult] = await Promise.all([
    supabase.from('candidates').select('*').eq('id', interviewInvite.candidate_id).single(),
    supabase.from('hiring_projects').select('*').eq('id', interviewInvite.hiring_project_id).single(),
    interviewInvite.cv_evaluation_id
      ? supabase.from('cv_evaluations').select('*').eq('id', interviewInvite.cv_evaluation_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    interviewInvite.interview_set_id
      ? supabase.from('ai_interview_sets').select('*').eq('id', interviewInvite.interview_set_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('ai_interview_sessions')
      .select('*')
      .eq('invite_id', interviewInvite.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (candidateResult.error) throw candidateResult.error;
  if (projectResult.error) throw projectResult.error;
  if (cvResult.error) throw cvResult.error;
  if (setResult.error) throw setResult.error;
  if (sessionResult.error) throw sessionResult.error;

  const session = (sessionResult.data as AiInterviewSession | null) ?? null;
  const questions = interviewInvite.interview_set_id ? await fetchQuestionsForSet(interviewInvite.interview_set_id) : [];
  const messages = session ? await fetchSessionMessages(session.id) : [];

  return {
    invite: interviewInvite,
    candidate: candidateResult.data as Candidate,
    project: projectResult.data as HiringProject,
    cvEvaluation: (cvResult.data as CvEvaluation | null) ?? null,
    interviewSet: (setResult.data as AiInterviewSet | null) ?? null,
    questions,
    session,
    messages,
  };
}

export async function startInterviewSession(context: InterviewContext): Promise<AiInterviewSession> {
  if (context.session) return context.session;

  if (isDemoMode) return { ...demoInterviewSession, id: `demo-session-${Date.now()}`, invite_id: context.invite.id, status: 'Started', completed_at: null, transcript: null, analysis: null, recommendation: null, overall_score: 0 };

  const { session } = await publicInterviewRequest<{ session: AiInterviewSession }>({
    action: 'start',
    token: context.invite.token,
  });
  return session;
}

export async function startInterviewSessionInSupabase(context: InterviewContext): Promise<AiInterviewSession> {
  if (context.session) return context.session;

  const now = new Date().toISOString();
  const [{ data: session, error: sessionError }, { error: inviteError }] = await Promise.all([
    supabase
      .from('ai_interview_sessions')
      .insert({
        invite_id: context.invite.id,
        candidate_id: context.candidate.id,
        hiring_project_id: context.project.id,
        status: 'Started',
        started_at: now,
      })
      .select('*')
      .single(),
    supabase
      .from('ai_interview_invites')
      .update({ status: 'Started', started_at: now, updated_at: now })
      .eq('id', context.invite.id),
  ]);

  if (sessionError) throw sessionError;
  if (inviteError) throw inviteError;
  return session as AiInterviewSession;
}

export async function markInterviewIncomplete(input: {
  sessionId: string;
  inviteId: string;
  token?: string;
  transcript?: string;
}): Promise<void> {
  if (input.token) {
    await publicInterviewRequest<{ ok: boolean }>({
      action: 'incomplete',
      token: input.token,
      sessionId: input.sessionId,
      transcript: input.transcript,
    });
    return;
  }

  const now = new Date().toISOString();
  const [{ error: sessionError }, { error: inviteError }] = await Promise.all([
    supabase
      .from('ai_interview_sessions')
      .update({
        status: 'Failed',
        transcript: input.transcript || null,
        completed_at: now,
        updated_at: now,
      })
      .eq('id', input.sessionId),
    supabase
      .from('ai_interview_invites')
      .update({ status: 'Cancelled', completed_at: now, updated_at: now })
      .eq('id', input.inviteId),
  ]);

  if (sessionError) throw sessionError;
  if (inviteError) throw inviteError;
}

export async function fetchSessionMessages(sessionId: string): Promise<AiInterviewMessage[]> {
  const { data, error } = await supabase
    .from('ai_interview_messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('sequence', { ascending: true });

  if (error) throw error;
  return (data ?? []) as AiInterviewMessage[];
}

export async function saveInterviewMessage(input: {
  session_id: string;
  role: 'ai' | 'candidate' | 'system';
  content: string;
  question_id?: string | null;
  sequence: number;
  token?: string;
}): Promise<AiInterviewMessage> {
  if (isDemoMode) return { id: `demo-message-${Date.now()}`, session_id: input.session_id, role: input.role, content: input.content, question_id: input.question_id ?? null, sequence: input.sequence, created_at: new Date().toISOString() };
  if (input.token) {
    const { message } = await publicInterviewRequest<{ message: AiInterviewMessage }>({
      action: 'message',
      token: input.token,
      session_id: input.session_id,
      role: input.role,
      content: input.content,
      question_id: input.question_id ?? null,
      sequence: input.sequence,
    });
    return message;
  }

  const { data, error } = await supabase
    .from('ai_interview_messages')
    .insert({
      session_id: input.session_id,
      role: input.role,
      content: input.content,
      question_id: input.question_id ?? null,
      sequence: input.sequence,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as AiInterviewMessage;
}

function contextBlock(context: InterviewContext) {
  const project = context.project;
  const candidate = context.candidate;
  const cv = context.cvEvaluation;
  const skills = project.required_skills?.join(', ') || 'Not specified';
  const parsedSkills = cv?.parsed_skills?.join(', ') || 'Not available';

  return `
Hiring Project:
- Title: ${project.title}
- Department: ${project.department ?? 'Not specified'}
- Location: ${project.location ?? 'Not specified'}
- Job Type: ${project.job_type ?? 'Not specified'}
- Required Skills: ${skills}
- Required Experience: ${project.required_experience_years ?? 0}+ years
- Required Education: ${project.required_education ?? 'Not specified'}
- Job Description: ${(project.description ?? 'No job description provided.').slice(0, 5000)}

Candidate:
- Name: ${candidate.full_name}
- Email: ${candidate.email}
- Location: ${candidate.location ?? cv?.parsed_location ?? 'Not specified'}
- Resume Summary: ${(cv?.parsed_summary ?? 'No parsed resume summary available.').slice(0, 2500)}
- Resume Skills: ${parsedSkills}
- Parsed Experience: ${cv?.parsed_experience_years ?? 'Not available'}
- Parsed Education: ${cv?.parsed_education ?? 'Not available'}
- CV Match Score: ${cv?.total_score ?? 'Not available'}
`;
}

export async function generateOpeningQuestion(context: InterviewContext, interviewLanguage = 'English'): Promise<string> {
  const firstQuestion = context.questions[0]?.question_text;
  const prompt = `You are an AI interviewer for a hiring project. Start the interview warmly and ask exactly one concise first question.

Use this predefined question as the base:
${firstQuestion ?? 'Ask the candidate to introduce themselves and connect their experience to the role.'}

Context:
${contextBlock(context)}

Rules:
- Conduct the interview in ${interviewLanguage}.
- Speak directly to ${context.candidate.full_name}.
- One question only.
- No markdown.
- Keep it under 70 words.`;

  try {
    return await callOpenAI(prompt, { temperature: 0.45, maxOutputTokens: 220 });
  } catch (err) {
    console.warn('OpenAI opening question failed, using predefined question:', err);
    return firstQuestion ?? `Hi ${context.candidate.full_name}, please introduce yourself and summarize the experience most relevant to ${context.project.title}.`;
  }
}

export async function generateFollowUpQuestion(input: OpenAIInterviewTurnInput): Promise<string> {
  const transcript = input.messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join('\n');
  const targetQuestion = input.currentQuestion?.question_text?.trim();
  const targetSignal = input.currentQuestion?.expected_signal?.trim();

  const prompt = `You are conducting a structured AI hiring interview. Ask the next required single question in a natural conversational style.

Context:
${contextBlock(input.context)}

Transcript so far:
${transcript || 'No transcript yet.'}

Next required question:
${targetQuestion || 'Ask one concise role-relevant follow-up based on the latest candidate answer.'}

Expected signal for this question:
${targetSignal || 'Role fit, evidence, communication, and relevance to the job.'}

Rules:
- Conduct the interview in ${input.interviewLanguage || 'English'}.
- Stay on the next required question above. You may rephrase it warmly, but do not switch topics.
- If the latest answer was shallow or unclear, make the required question slightly more specific using the candidate's answer, resume, JD, or skill gaps.
- Ask exactly one question.
- Do not reveal scoring, expected signals, or evaluation criteria.
- No markdown.
- Keep it under 80 words.`;

  try {
    return await callOpenAI(prompt, { temperature: 0.55, maxOutputTokens: 260 });
  } catch (err) {
    console.warn('OpenAI follow-up failed, using next predefined question:', err);
    const answerCount = input.messages.filter((message) => message.role === 'candidate').length;
    return input.context.questions[answerCount]?.question_text ?? 'Thank you. Could you share one specific example that shows why you are a strong fit for this role?';
  }
}

export async function generateTransition(context: InterviewContext, candidateAnswer: string, nextQuestion: string, interviewLanguage = 'English') {
  const cleanQuestion = nextQuestion.trim();
  if (!cleanQuestion) return '';

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), TRANSITION_TIMEOUT_MS);

  try {
    const response = await fetch('/api/transition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        previousAnswer: candidateAnswer,
        nextQuestion: cleanQuestion,
        role: context.project.title,
        company: 'the hiring team',
        interviewLanguage,
      }),
    });

    const data = await response.json().catch(() => ({}));
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    if (response.ok && text) return text;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      console.warn('AI interview transition failed:', error);
    }
  } finally {
    window.clearTimeout(timeout);
  }

  return cleanQuestion;
}

export async function analyzeInterview(context: InterviewContext, messages: AiInterviewMessage[]): Promise<InterviewAnalysis> {
  const transcript = messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join('\n');
  const requiredSkills = context.project.required_skills ?? [];
  const fallback: InterviewAnalysis = {
    overallScore: 0,
    recommendation: 'Maybe',
    summary: 'The interview could not be analyzed automatically. Please review the transcript manually.',
    strengths: [],
    concerns: ['Automatic analysis failed.'],
    factorScores: {
      relevance: 0,
      technical: 0,
      experience: 0,
      communication: 0,
      behavioral: 0,
      evidence: 0,
      consistency: 0,
      motivation: 0,
      risk: 100,
    },
    skillRatings: [],
    communicationScore: 0,
    roleFitScore: 0,
    technicalScore: 0,
    suggestedNextSteps: ['Review transcript manually'],
    decisionRationale: 'Automatic analysis failed.',
    evidenceSummary: 'No reliable automated evidence summary is available.',
    roleAlignment: 'Unknown',
    riskFlags: ['Automatic analysis failed'],
    confidence: 'Low',
    evidenceGaps: ['Automatic analysis failed'],
  };

  const prompt = `You are an expert hiring interviewer and evidence-based recruitment evaluator. Analyze this completed interview only after the interview has ended and return ONLY valid JSON.

Context:
${contextBlock(context)}

Transcript:
${transcript}

Evaluation principles:
- Judge the candidate for this specific role, not as a generic applicant.
- Compare transcript evidence against the job title, required skills, required experience, required education, job description, and CV match context.
- Reward concrete evidence: specific projects, responsibilities, metrics, tools, business impact, tradeoffs, and ownership.
- Penalize vague, scripted, contradictory, off-topic, or unsupported answers.
- Do not infer protected traits, personality traits, medical status, age, religion, caste, family status, gender, ethnicity, nationality, disability, or any other protected-class attribute.
- Do not reward answer length by itself. Score substance, relevance, and evidence.
- If the transcript is thin or transcription quality is poor, lower confidence, add evidence gaps, and avoid a strong recommendation.

One-word factors:
Relevance, Technical, Experience, Communication, Behavioral, Evidence, Consistency, Motivation, Risk.

Factor definitions:
- relevance: alignment with the role, responsibilities, job description, and required skills.
- technical: demonstrated skill depth for the required skills and domain tasks.
- experience: credible years, scope, ownership, seniority, and project/work history evidence.
- communication: clarity, structure, directness, and ability to explain work.
- behavioral: problem solving, collaboration, accountability, resilience, and stakeholder handling.
- evidence: specificity, examples, measurable impact, named tools/processes, and proof quality.
- consistency: alignment between interview answers, CV context, and earlier answers.
- motivation: understanding of the role and practical first-90-days interest.
- risk: hiring risk from missing evidence, contradictions, shallow answers, role gaps, or poor transcript quality. Higher risk means worse.

Scoring formula to apply:
overallScore =
  relevance * 0.18 +
  technical * 0.18 +
  experience * 0.16 +
  communication * 0.12 +
  behavioral * 0.12 +
  evidence * 0.14 +
  consistency * 0.06 +
  motivation * 0.04 -
  max(0, risk - 55) * 0.20

Recommendation guidance:
- Strong Hire: score >= 85, confidence High or Medium, strong role evidence, low risk, no critical gaps.
- Hire: score >= 75, enough role evidence, manageable gaps.
- Maybe: score >= 58, useful signal but missing evidence or mixed fit.
- No Hire: score < 58, critical gaps, high risk, or insufficient evidence.

Return this exact JSON shape:
{
  "overallScore": number from 0 to 100,
  "recommendation": "Strong Hire" | "Hire" | "Maybe" | "No Hire",
  "summary": "short hiring summary",
  "strengths": ["specific strength"],
  "concerns": ["specific concern"],
  "factorScores": {
    "relevance": number from 0 to 100,
    "technical": number from 0 to 100,
    "experience": number from 0 to 100,
    "communication": number from 0 to 100,
    "behavioral": number from 0 to 100,
    "evidence": number from 0 to 100,
    "consistency": number from 0 to 100,
    "motivation": number from 0 to 100,
    "risk": number from 0 to 100
  },
  "skillRatings": [{"skill": "skill name", "score": number from 0 to 100, "evidence": "short evidence"}],
  "communicationScore": number from 0 to 100,
  "roleFitScore": number from 0 to 100,
  "technicalScore": number from 0 to 100,
  "suggestedNextSteps": ["specific next step"],
  "decisionRationale": "why this recommendation was chosen",
  "evidenceSummary": "what interview evidence mattered most",
  "roleAlignment": "one sentence on role alignment",
  "riskFlags": ["specific hiring risk"],
  "confidence": "High" | "Medium" | "Low",
  "evidenceGaps": ["missing evidence or interview limitation"]
}

Scoring rules:
- Base scores only on transcript evidence and role requirements.
- If evidence is thin, incomplete, or transcription quality is poor, lower confidence and use "Maybe" or "No Hire" instead of guessing.
- Do not infer protected traits or personal attributes.
- Cite concise evidence in skillRatings.evidence; use "Insufficient evidence" when needed.
- Include skillRatings for these required skills when present: ${requiredSkills.length ? requiredSkills.join(', ') : 'no explicit required skills'}.
- Never reward answer length by itself.`;

  let parsed = fallback;
  try {
    const raw = await callOpenAI(prompt, { json: true, temperature: 0.25, maxOutputTokens: 2400 });
    parsed = parseJson<InterviewAnalysis>(raw, fallback);
  } catch (err) {
    console.warn('OpenAI analysis failed, using fallback interview analysis:', err);
    const candidateAnswers = messages.filter((message) => message.role === 'candidate');
    const averageLength = candidateAnswers.length
      ? candidateAnswers.reduce((sum, message) => sum + message.content.length, 0) / candidateAnswers.length
      : 0;
    const basicScore = Math.max(35, Math.min(72, Math.round(averageLength / 4)));
    parsed = {
      ...fallback,
      overallScore: basicScore,
      communicationScore: basicScore,
      roleFitScore: basicScore,
      technicalScore: Math.max(30, basicScore - 8),
      recommendation: basicScore >= 65 ? 'Maybe' : 'No Hire',
      summary: 'The interview was completed, but automatic analysis was unavailable. Recruiter review is required before making a decision.',
      concerns: ['Automatic analysis was unavailable. Review the transcript manually before making a decision.'],
      suggestedNextSteps: ['Review transcript manually', 'Run a human follow-up interview if the candidate appears promising'],
    };
  }

  const clampScore = (value: unknown) => Math.max(0, Math.min(100, Number(value) || 0));
  const factors = {
    relevance: clampScore(parsed.factorScores?.relevance ?? parsed.roleFitScore),
    technical: clampScore(parsed.factorScores?.technical ?? parsed.technicalScore),
    experience: clampScore(parsed.factorScores?.experience ?? parsed.roleFitScore),
    communication: clampScore(parsed.factorScores?.communication ?? parsed.communicationScore),
    behavioral: clampScore(parsed.factorScores?.behavioral ?? parsed.roleFitScore),
    evidence: clampScore(parsed.factorScores?.evidence ?? parsed.overallScore),
    consistency: clampScore(parsed.factorScores?.consistency ?? parsed.overallScore),
    motivation: clampScore(parsed.factorScores?.motivation ?? parsed.roleFitScore),
    risk: clampScore(parsed.factorScores?.risk ?? (parsed.evidenceGaps?.length ? 70 : 35)),
  };
  const weightedScore = Math.round(Math.max(0, Math.min(100,
    factors.relevance * 0.18 +
    factors.technical * 0.18 +
    factors.experience * 0.16 +
    factors.communication * 0.12 +
    factors.behavioral * 0.12 +
    factors.evidence * 0.14 +
    factors.consistency * 0.06 +
    factors.motivation * 0.04 -
    Math.max(0, factors.risk - 55) * 0.20
  )));
  const confidence = (['High', 'Medium', 'Low'].includes(parsed.confidence ?? '')
    ? parsed.confidence
    : factors.evidence >= 70 && factors.risk < 55
      ? 'High'
      : factors.evidence >= 45
        ? 'Medium'
        : 'Low') as 'High' | 'Medium' | 'Low';
  const recommendation: AiInterviewRecommendation = weightedScore >= 85 && confidence !== 'Low' && factors.risk < 55
    ? 'Strong Hire'
    : weightedScore >= 75 && factors.risk < 70
      ? 'Hire'
      : weightedScore >= 58
        ? 'Maybe'
        : 'No Hire';

  return {
    ...fallback,
    ...parsed,
    overallScore: weightedScore,
    communicationScore: factors.communication,
    roleFitScore: factors.relevance,
    technicalScore: factors.technical,
    recommendation,
    factorScores: factors,
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
    concerns: Array.isArray(parsed.concerns) ? parsed.concerns : [],
    suggestedNextSteps: Array.isArray(parsed.suggestedNextSteps) ? parsed.suggestedNextSteps : [],
    skillRatings: Array.isArray(parsed.skillRatings) ? parsed.skillRatings : [],
    riskFlags: Array.isArray(parsed.riskFlags) ? parsed.riskFlags : [],
    confidence,
    evidenceGaps: Array.isArray(parsed.evidenceGaps) ? parsed.evidenceGaps : [],
  };
}

export async function uploadInterviewRecording(sessionId: string, inviteToken: string, blob: Blob): Promise<string> {
  const signedUrlResponse = await fetch('/api/interview-recording-upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      token: inviteToken,
      fileName: 'interview.webm',
    }),
  });

  const signedUrlData = await signedUrlResponse.json().catch(() => ({}));
  if (!signedUrlResponse.ok) {
    const error = typeof signedUrlData?.error === 'string' ? signedUrlData.error : 'Could not prepare recording upload';
    throw new Error(error);
  }

  if (typeof signedUrlData?.path !== 'string' || typeof signedUrlData?.token !== 'string') {
    throw new Error('Recording upload URL response was invalid.');
  }

  const { error: signedUploadError } = await supabase.storage
    .from('ai-interview-recordings')
    .uploadToSignedUrl(signedUrlData.path, signedUrlData.token, blob, {
      contentType: 'video/webm',
      upsert: true,
    });

  if (!signedUploadError) return signedUrlData.path;

  const formData = new FormData();
  formData.append('sessionId', sessionId);
  formData.append('token', inviteToken);
  formData.append('recording', blob, 'interview.webm');

  const response = await fetch('/api/interview-recording-upload', {
    method: 'POST',
    body: formData,
  });

  const data = await response.json().catch(() => ({}));
  if (response.ok && typeof data?.path === 'string') {
    return data.path;
  }

  const serverError = typeof data?.error === 'string' ? data.error : 'Recording upload failed';
  const { data: authData } = await supabase.auth.getSession();
  if (!authData.session) throw new Error(serverError);

  const path = `${sessionId}/${Date.now()}-interview.webm`;
  const { error: uploadError } = await supabase.storage
    .from('ai-interview-recordings')
    .upload(path, blob, {
      contentType: 'video/webm',
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) throw new Error(`${serverError}. Signed upload failed: ${signedUploadError.message}. Authenticated fallback also failed: ${uploadError.message}`);
  return path;
}

export async function completeInterviewSession(input: {
  context: InterviewContext;
  sessionId: string;
  messages: AiInterviewMessage[];
  recordingUrl?: string | null;
}): Promise<InterviewAnalysis> {
  const analysis = await analyzeInterview(input.context, input.messages);
  const transcript = input.messages.map((message) => `${message.role}: ${message.content}`).join('\n\n');

  await publicInterviewRequest<{ ok: boolean }>({
    action: 'complete',
    token: input.context.invite.token,
    sessionId: input.sessionId,
    recordingUrl: input.recordingUrl ?? null,
    transcript,
    analysis,
  });

  return analysis;
}

export async function completeInterviewSessionInSupabase(input: {
  context: InterviewContext;
  sessionId: string;
  messages: AiInterviewMessage[];
  recordingUrl?: string | null;
}): Promise<InterviewAnalysis> {
  const analysis = await analyzeInterview(input.context, input.messages);
  const now = new Date().toISOString();
  const transcript = input.messages.map((message) => `${message.role}: ${message.content}`).join('\n\n');

  const [{ error: sessionError }, { error: inviteError }] = await Promise.all([
    supabase
      .from('ai_interview_sessions')
      .update({
        status: 'Completed',
        recording_url: input.recordingUrl ?? null,
        transcript,
        analysis,
        overall_score: analysis.overallScore,
        recommendation: analysis.recommendation,
        completed_at: now,
        updated_at: now,
      })
      .eq('id', input.sessionId),
    supabase
      .from('ai_interview_invites')
      .update({ status: 'Completed', completed_at: now, updated_at: now })
      .eq('id', input.context.invite.id),
  ]);

  if (sessionError) throw sessionError;
  if (inviteError) throw inviteError;
  return analysis;
}

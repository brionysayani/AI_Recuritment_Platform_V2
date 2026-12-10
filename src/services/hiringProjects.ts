import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  demoCandidates,
  demoEvaluations,
  demoJobPosts,
  demoProjects,
  demoProjectsWithStats,
} from '../data/demoData';
import type { HiringProject, ProjectWithStats, CvEvaluation, Candidate } from '../types/database';
import type { JobType, ProjectStatus } from '../types/database';

export interface CandidateWithStats extends Candidate {
  project_count: number;
  latest_status: string | null;
  latest_score: number | null;
  latest_project_title: string | null;
}

type EvaluationWithProject = CvEvaluation & {
  hiring_project?: Pick<HiringProject, 'id' | 'title'> | null;
};

export type DashboardEvaluation = Pick<
  CvEvaluation,
  | 'id'
  | 'candidate_id'
  | 'hiring_project_id'
  | 'source_platform'
  | 'status'
  | 'shortlisted'
  | 'total_score'
  | 'parsed_name'
  | 'parsed_email'
  | 'applied_at'
  | 'created_at'
  | 'updated_at'
> & {
  candidate?: Pick<Candidate, 'id' | 'full_name' | 'email'> | null;
  hiring_project?: Pick<HiringProject, 'id' | 'title'> | null;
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

function evaluationDate(evaluation: CvEvaluation) {
  return new Date(evaluation.created_at || evaluation.applied_at || 0).getTime();
}

async function attachCandidatesToEvaluations(evaluations: CvEvaluation[]): Promise<CvEvaluation[]> {
  const candidateIds = Array.from(
    new Set(
      evaluations
        .map((evaluation) => evaluation.candidate_id)
        .filter((candidateId): candidateId is string => Boolean(candidateId))
    )
  );

  if (candidateIds.length === 0) return evaluations;

  const { data: candidates, error } = await supabase
    .from('candidates')
    .select('id, full_name, email, phone, linkedin_url, location, fingerprint, created_at, updated_at')
    .in('id', candidateIds);

  if (error) {
    console.warn('Could not read candidate records for project evaluations:', error);
    return evaluations;
  }

  const candidatesById = new Map((candidates || []).map((candidate) => [candidate.id, candidate as Candidate]));

  return evaluations.map((evaluation) => ({
    ...evaluation,
    candidate: evaluation.candidate_id
      ? candidatesById.get(evaluation.candidate_id) ?? candidateFromEvaluation(evaluation) ?? undefined
      : undefined,
  }));
}

// Fetch all candidates with their evaluation stats
export async function fetchAllCandidates(): Promise<CandidateWithStats[]> {
  if (!isSupabaseConfigured) {
    const candidatesById = new Map<string, Candidate>(demoCandidates.map((candidate) => [candidate.id, candidate]));
    const evaluationsByCandidate = new Map<string, EvaluationWithProject[]>();

    for (const evaluation of demoEvaluations) {
      if (!evaluation.candidate_id) continue;
      const existing = evaluationsByCandidate.get(evaluation.candidate_id) ?? [];
      existing.push({
        ...evaluation,
        hiring_project: demoProjects.find((project) => project.id === evaluation.hiring_project_id) ?? null,
      });
      evaluationsByCandidate.set(evaluation.candidate_id, existing);

      if (!candidatesById.has(evaluation.candidate_id)) {
        const fallbackCandidate = candidateFromEvaluation(evaluation);
        if (fallbackCandidate) candidatesById.set(evaluation.candidate_id, fallbackCandidate);
      }
    }

    return Array.from(candidatesById.values())
      .map((candidate) => {
        const allEvals = (evaluationsByCandidate.get(candidate.id) ?? []).sort((a, b) => evaluationDate(b) - evaluationDate(a));
        const latest = allEvals[0];
        const projectIds = new Set(allEvals.map((evaluation) => evaluation.hiring_project_id).filter(Boolean));

        return {
          ...candidate,
          project_count: projectIds.size || allEvals.length,
          latest_status: latest?.status ?? null,
          latest_score: latest?.total_score ?? null,
          latest_project_title: latest?.hiring_project?.title ?? null,
        } as CandidateWithStats;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  const [candidateResult, evaluationResult] = await Promise.all([
    supabase
      .from('candidates')
      .select('id, full_name, email, phone, linkedin_url, location, fingerprint, created_at, updated_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('cv_evaluations')
      .select(`
        *,
        hiring_project:hiring_projects (id, title)
      `)
      .not('candidate_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000),
  ]);

  if (evaluationResult.error) throw evaluationResult.error;
  if (candidateResult.error) {
    console.warn('Could not read candidate records; falling back to CV evaluation data:', candidateResult.error);
  }

  const candidatesById = new Map<string, Candidate>();
  for (const candidate of (candidateResult.data ?? []) as Candidate[]) {
    candidatesById.set(candidate.id, candidate);
  }

  const evaluationsByCandidate = new Map<string, EvaluationWithProject[]>();
  for (const evaluation of (evaluationResult.data ?? []) as EvaluationWithProject[]) {
    if (!evaluation.candidate_id) continue;
    const existing = evaluationsByCandidate.get(evaluation.candidate_id) ?? [];
    existing.push(evaluation);
    evaluationsByCandidate.set(evaluation.candidate_id, existing);

    if (!candidatesById.has(evaluation.candidate_id)) {
      const fallbackCandidate = candidateFromEvaluation(evaluation);
      if (fallbackCandidate) candidatesById.set(evaluation.candidate_id, fallbackCandidate);
    }
  }

  return Array.from(candidatesById.values())
    .map((candidate) => {
      const allEvals = (evaluationsByCandidate.get(candidate.id) ?? [])
        .sort((a, b) => evaluationDate(b) - evaluationDate(a));
      const latest = allEvals[0];
      const projectIds = new Set(allEvals.map((evaluation) => evaluation.hiring_project_id).filter(Boolean));

      return {
        ...candidate,
        project_count: projectIds.size || allEvals.length,
        latest_status: latest?.status ?? null,
        latest_score: latest?.total_score ?? null,
        latest_project_title: latest?.hiring_project?.title ?? null,
      } as CandidateWithStats;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function fetchDashboardEvaluations(): Promise<DashboardEvaluation[]> {
  if (!isSupabaseConfigured) {
    return demoEvaluations.map((evaluation) => ({
      ...evaluation,
      candidate: demoCandidates.find((candidate) => candidate.id === evaluation.candidate_id) ?? null,
      hiring_project: demoProjects.find((project) => project.id === evaluation.hiring_project_id) ?? null,
    }));
  }

  const { data, error } = await supabase
    .from('cv_evaluations')
    .select(`
      id,
      candidate_id,
      hiring_project_id,
      source_platform,
      status,
      shortlisted,
      total_score,
      parsed_name,
      parsed_email,
      applied_at,
      created_at,
      updated_at,
      candidate:candidates (id, full_name, email),
      hiring_project:hiring_projects (id, title)
    `)
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) throw error;
  return ((data ?? []) as Array<DashboardEvaluation & {
    candidate?: DashboardEvaluation['candidate'] | DashboardEvaluation['candidate'][];
    hiring_project?: DashboardEvaluation['hiring_project'] | DashboardEvaluation['hiring_project'][];
  }>).map((evaluation) => ({
    ...evaluation,
    candidate: Array.isArray(evaluation.candidate) ? evaluation.candidate[0] ?? null : evaluation.candidate ?? null,
    hiring_project: Array.isArray(evaluation.hiring_project) ? evaluation.hiring_project[0] ?? null : evaluation.hiring_project ?? null,
  }));
}

// Fetch all hiring projects with aggregated candidate stats
export async function fetchProjectsWithStats(): Promise<ProjectWithStats[]> {
  if (!isSupabaseConfigured) {
    return demoProjectsWithStats;
  }

  const { data: projects, error } = await supabase
    .from('hiring_projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  if (!projects) return [];

  // For each project, compute stats from cv_evaluations
  const enriched = await Promise.all(
    projects.map(async (project: HiringProject) => {
      const { data: evals } = await supabase
        .from('cv_evaluations')
        .select('id, status, shortlisted')
        .eq('hiring_project_id', project.id);

      const allEvals = evals || [];

      return {
        ...project,
        total_candidates: allEvals.length,
        shortlisted: allEvals.filter((e) => e.shortlisted === true).length,
        screened: allEvals.filter((e) => e.status === 'Screened').length,
        rejected: allEvals.filter((e) => e.status === 'Rejected').length,
      } as ProjectWithStats;
    })
  );

  return enriched;
}

// Fetch a single hiring project by ID
export async function fetchProjectById(id: string): Promise<HiringProject | null> {
  if (!isSupabaseConfigured) {
    return demoProjects.find((project) => project.id === id) ?? null;
  }

  const { data, error } = await supabase
    .from('hiring_projects')
    .select('*')
    .eq('id', id)
    .single();

  if (error) throw error;
  return data;
}

// Fetch cv_evaluations for a project by exact hiring_project_id, then attach candidate data by candidate_id.
export async function fetchEvaluationsForProject(projectId: string): Promise<CvEvaluation[]> {
  if (!isSupabaseConfigured) {
    return demoEvaluations
      .filter((evaluation) => evaluation.hiring_project_id === projectId)
      .map((evaluation) => ({
        ...evaluation,
        candidate: demoCandidates.find((candidate) => candidate.id === evaluation.candidate_id) ?? undefined,
      }));
  }

  const { data, error } = await supabase
    .from('cv_evaluations')
    .select('*')
    .eq('hiring_project_id', projectId)
    .order('total_score', { ascending: false });

  if (error) throw error;
  return attachCandidatesToEvaluations((data || []) as CvEvaluation[]);
}

async function fetchEvaluationForCandidateProject(
  candidateId: string,
  projectId: string
): Promise<CvEvaluation | null> {
  const { data, error } = await supabase
    .from('cv_evaluations')
    .select('*')
    .eq('candidate_id', candidateId)
    .eq('hiring_project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  const [evaluation] = await attachCandidatesToEvaluations(data ? [data as CvEvaluation] : []);
  return evaluation ?? null;
}

// Update evaluation status (shortlist / reject / advance)
export async function updateEvaluationStatus(
  evaluationId: string,
  updates: Partial<Pick<CvEvaluation, 'status' | 'shortlisted' | 'shortlist_reason' | 'reject_reason'>>
): Promise<void> {
  const { error } = await supabase
    .from('cv_evaluations')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', evaluationId);

  if (error) throw error;
}

// Create a new hiring project
export async function createHiringProject(
  project: Omit<HiringProject, 'id' | 'created_at' | 'updated_at'>
): Promise<HiringProject> {
  const { data, error } = await supabase
    .from('hiring_projects')
    .insert(project)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Create or get candidate by email
export async function createOrGetCandidate(candidateData: {
  full_name: string;
  email: string;
  phone?: string;
  location?: string;
  linkedin_url?: string;
}): Promise<string> {
  // First check if candidate exists by email
  const { data: existing } = await supabase
    .from('candidates')
    .select('id')
    .eq('email', candidateData.email)
    .single();

  if (existing) {
    return existing.id;
  }

  // Create new candidate
  const { data, error } = await supabase
    .from('candidates')
    .insert({
      full_name: candidateData.full_name,
      email: candidateData.email,
      phone: candidateData.phone || null,
      location: candidateData.location || null,
      linkedin_url: candidateData.linkedin_url || null,
    })
    .select('id')
    .single();

  if (error) throw error;
  return data.id;
}

// Create CV evaluation for a candidate
export async function createCvEvaluation(evaluationData: {
  candidate_id: string;
  hiring_project_id: string;
  source_platform?: string;
  parsed_name?: string;
  parsed_email?: string;
  parsed_phone?: string;
  parsed_location?: string;
  parsed_experience_years?: number;
  parsed_skills?: string[];
  skills_match_score?: number;
  experience_score?: number;
  education_score?: number;
  total_score?: number;
}): Promise<CvEvaluation> {
  const existing = await fetchEvaluationForCandidateProject(
    evaluationData.candidate_id,
    evaluationData.hiring_project_id
  );

  if (existing) return existing;

  const { data, error } = await supabase
    .from('cv_evaluations')
    .insert({
      candidate_id: evaluationData.candidate_id,
      hiring_project_id: evaluationData.hiring_project_id,
      source_platform: evaluationData.source_platform || 'Manual',
      parsed_name: evaluationData.parsed_name,
      parsed_email: evaluationData.parsed_email,
      parsed_phone: evaluationData.parsed_phone,
      parsed_location: evaluationData.parsed_location,
      parsed_experience_years: evaluationData.parsed_experience_years || 0,
      parsed_skills: evaluationData.parsed_skills || [],
      skills_match_score: evaluationData.skills_match_score || 0,
      experience_score: evaluationData.experience_score || 0,
      education_score: evaluationData.education_score || 0,
      additional_score: 0,
      total_score: evaluationData.total_score || 0,
      status: 'New',
      shortlisted: false,
      applied_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (error) throw error;
  const [evaluation] = await attachCandidatesToEvaluations([data as CvEvaluation]);
  return evaluation;
}

export async function linkExistingCandidateToProject(
  candidateId: string,
  projectId: string
): Promise<CvEvaluation> {
  const existing = await fetchEvaluationForCandidateProject(candidateId, projectId);
  if (existing) return existing;

  const { data: candidate, error: candidateError } = await supabase
    .from('candidates')
    .select('*')
    .eq('id', candidateId)
    .single();

  if (candidateError) throw candidateError;

  return createCvEvaluation({
    candidate_id: candidate.id,
    hiring_project_id: projectId,
    source_platform: 'Manual',
    parsed_name: candidate.full_name,
    parsed_email: candidate.email,
    parsed_phone: candidate.phone ?? undefined,
    parsed_location: candidate.location ?? undefined,
    parsed_experience_years: 0,
    parsed_skills: [],
    skills_match_score: 0,
    experience_score: 0,
    education_score: 0,
    total_score: 0,
  });
}

// Add candidate manually to a project
export async function addCandidateManually(
  projectId: string,
  candidateData: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    location?: string;
    linkedinUrl?: string;
    experienceYears?: number;
  }
): Promise<CvEvaluation> {
  // Create or get candidate
  const candidateId = await createOrGetCandidate({
    full_name: `${candidateData.firstName} ${candidateData.lastName}`,
    email: candidateData.email,
    phone: candidateData.phone,
    location: candidateData.location,
    linkedin_url: candidateData.linkedinUrl,
  });

  // Create evaluation with basic scores
  const experienceYears = candidateData.experienceYears || 0;
  const experienceScore = Math.min(experienceYears * 10, 100);
  const totalScore = experienceScore * 0.4 + 30; // Basic score calculation

  const evaluation = await createCvEvaluation({
    candidate_id: candidateId,
    hiring_project_id: projectId,
    source_platform: 'Manual',
    parsed_name: `${candidateData.firstName} ${candidateData.lastName}`,
    parsed_email: candidateData.email,
    parsed_phone: candidateData.phone,
    parsed_location: candidateData.location,
    parsed_experience_years: experienceYears,
    skills_match_score: 50,
    experience_score: experienceScore,
    education_score: 50,
    total_score: totalScore,
  });

  return evaluation;
}

// Update hiring project description
export async function updateProjectDescription(
  projectId: string,
  description: string
): Promise<void> {
  const { error } = await supabase
    .from('hiring_projects')
    .update({ description, updated_at: new Date().toISOString() })
    .eq('id', projectId);

  if (error) throw error;
}

export interface ProjectUpdateInput {
  title: string;
  department: string | null;
  location: string | null;
  job_type: JobType;
  required_skills: string[];
  required_experience_years: number;
  required_education: string | null;
  description: string | null;
  status: ProjectStatus;
}

export async function updateHiringProject(
  projectId: string,
  updates: ProjectUpdateInput
): Promise<HiringProject> {
  const { data, error } = await supabase
    .from('hiring_projects')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', projectId)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function closeHiringProject(projectId: string): Promise<HiringProject> {
  const { data, error } = await supabase
    .from('hiring_projects')
    .update({ status: 'Closed', updated_at: new Date().toISOString() })
    .eq('id', projectId)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteHiringProject(projectId: string): Promise<void> {
  const { error } = await supabase
    .from('hiring_projects')
    .delete()
    .eq('id', projectId);

  if (error) {
    if (error.code === '23503') {
      throw new Error(
        'This project has linked candidates, evaluations, job posts, or interviews. Close it instead to preserve hiring history.'
      );
    }
    throw error;
  }
}

// Fetch job posts for a project
export async function fetchJobPostsForProject(projectId: string) {
  if (!isSupabaseConfigured) {
    return demoJobPosts.filter((jobPost) => jobPost.hiring_project_id === projectId);
  }

  const { data, error } = await supabase
    .from('job_posts')
    .select('*')
    .eq('hiring_project_id', projectId)
    .order('posted_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

// Create a new job post
export async function createJobPost(postData: {
  hiring_project_id: string;
  platform: string;
  post_url: string;
  external_job_id?: string;
}): Promise<void> {
  const { error } = await supabase
    .from('job_posts')
    .insert({
      hiring_project_id: postData.hiring_project_id,
      platform: postData.platform,
      post_url: postData.post_url,
      external_job_id: postData.external_job_id || null,
      posted_at: new Date().toISOString(),
      status: 'Active',
    });

  if (error) throw error;
}

// Update job post status
export async function updateJobPostStatus(
  postId: string,
  status: 'Active' | 'Closed'
): Promise<void> {
  const { error } = await supabase
    .from('job_posts')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', postId);

  if (error) throw error;
}

// Fetch the most recent cv_evaluation for a candidate (with full data)
export async function fetchLatestEvaluationForCandidate(candidateId: string): Promise<CvEvaluation | null> {
  const { data, error } = await supabase
    .from('cv_evaluations')
    .select('*')
    .eq('candidate_id', candidateId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return null;
  const [evaluation] = await attachCandidatesToEvaluations(data ? [data as CvEvaluation] : []);
  return evaluation ?? null;
}

// Delete job post
export async function deleteJobPost(postId: string): Promise<void> {
  const { error } = await supabase
    .from('job_posts')
    .delete()
    .eq('id', postId);

  if (error) throw error;
}

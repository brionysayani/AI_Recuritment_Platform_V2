/**
 * AI Job Description and Skills Generator.
 * Provider: OpenAI via server API route.
 * Model: gpt-4o-mini only.
 */

interface JobDescriptionInput {
  title: string;
  department?: string;
  location?: string;
  jobType: string;
  experienceYears: number;
  education?: string;
  skills: string[];
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `OpenAI request failed with ${response.status}`);
  }

  return data as T;
}

export async function generateJobDescription(input: JobDescriptionInput): Promise<string> {
  if (!input.title.trim()) {
    throw new Error('Please enter a job title before generating a description.');
  }

  const data = await postJson<{ description?: string }>('/api/ai-job-description', {
    mode: 'description',
    input,
  });

  if (!data.description?.trim()) throw new Error('OpenAI returned an empty job description.');
  return data.description;
}

export async function generateSkillsFromInput(
  input: JobDescriptionInput,
  description?: string
): Promise<string[]> {
  if (!input.title.trim()) {
    throw new Error('Please enter a job title before generating skills.');
  }

  const data = await postJson<{ skills?: string[] }>('/api/ai-job-description', {
    mode: 'skills',
    input,
    description,
  });

  if (!Array.isArray(data.skills) || data.skills.length === 0) {
    throw new Error('OpenAI returned no skills.');
  }

  return data.skills;
}

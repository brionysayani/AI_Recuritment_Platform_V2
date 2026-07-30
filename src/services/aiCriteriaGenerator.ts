/**
 * AI Criteria Generator.
 * Provider: OpenAI via server API route.
 * Model: gpt-4o-mini only.
 */

import type { CriterionType } from '../types/database';

export interface GeneratedCriteriaItem {
  criterion_name: string;
  criterion_description: string;
  weight: number;
  criterion_type: CriterionType;
  expected_value: string;
}

export interface GeneratedCriteria {
  name: string;
  description: string;
  items: GeneratedCriteriaItem[];
}

export async function generateCriteriaFromJobDescription(
  jobDescription: string
): Promise<GeneratedCriteria> {
  if (!jobDescription?.trim()) {
    throw new Error('Job description cannot be empty.');
  }

  const response = await fetch('/api/ai-criteria', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobDescription }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `OpenAI request failed with ${response.status}`);
  }

  if (!data?.criteria?.name || !Array.isArray(data.criteria.items)) {
    throw new Error('OpenAI returned an invalid criteria set.');
  }

  return data.criteria as GeneratedCriteria;
}

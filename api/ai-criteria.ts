import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { extractResponseText, getOpenAIConfig, OPENAI_BASE_URL, openAIHeaders, readOpenAIError } from './_lib/openai.js';
import type { CriterionType } from '../src/types/database.js';

interface GeneratedCriteriaItem {
  criterion_name: string;
  criterion_description: string;
  weight: number;
  criterion_type: CriterionType;
  expected_value: string;
}

interface GeneratedCriteria {
  name: string;
  description: string;
  items: GeneratedCriteriaItem[];
}

interface RequestBody {
  jobDescription?: string;
}

function buildCriteriaPrompt(jobDescription: string): string {
  return `Analyze this job description and return a JSON object only.

JOB DESCRIPTION:
${jobDescription.slice(0, 8000)}

Return this exact structure:
{
  "name": "concise criteria set name",
  "description": "brief description of what this criteria set evaluates",
  "items": [
    {
      "criterion_name": "short name",
      "criterion_description": "what to look for when evaluating this criterion",
      "weight": 0.8,
      "criterion_type": "skill",
      "expected_value": "concrete measurable expectation"
    }
  ]
}

Rules:
- Return only valid JSON
- 5 to 10 items only
- weight: 0.8-1.0 for must-haves, 0.3-0.5 for nice-to-haves
- criterion_type must be one of: skill, experience, education, custom
- Avoid protected-class or discriminatory criteria`;
}

function extractJson(raw: string): string {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (text.startsWith('{')) return text;
  const match = text.match(/\{[\s\S]*\}/);
  return match ? match[0] : text;
}

function parseCriteria(raw: string): GeneratedCriteria {
  const parsed = JSON.parse(extractJson(raw)) as Partial<GeneratedCriteria>;
  if (!parsed.name || !Array.isArray(parsed.items) || parsed.items.length === 0) {
    throw new Error('OpenAI response did not include a valid criteria set.');
  }

  const validTypes: CriterionType[] = ['skill', 'experience', 'education', 'custom'];
  const items = parsed.items.map((item, index) => ({
    criterion_name: String(item.criterion_name || `Criterion ${index + 1}`).slice(0, 100),
    criterion_description: String(item.criterion_description || '').slice(0, 500),
    weight: Math.min(1, Math.max(0.1, Number(item.weight) || 0.5)),
    criterion_type: validTypes.includes(item.criterion_type) ? item.criterion_type : 'custom',
    expected_value: String(item.expected_value || '').slice(0, 200),
  }));

  return {
    name: String(parsed.name).slice(0, 150),
    description: String(parsed.description || '').slice(0, 500),
    items,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { jobDescription } = req.body as RequestBody;
    if (!jobDescription?.trim()) return res.status(400).json({ error: 'Job description cannot be empty.' });

    const config = getOpenAIConfig();
    const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
      method: 'POST',
      headers: openAIHeaders(config.apiKey),
      body: JSON.stringify({
        model: config.model,
        input: buildCriteriaPrompt(jobDescription),
        temperature: 0.25,
        max_output_tokens: 1800,
        text: { format: { type: 'json_object' } },
      }),
    });

    if (!response.ok) return res.status(response.status).json({ error: await readOpenAIError(response) });
    const text = extractResponseText(await response.json());
    if (!text) return res.status(502).json({ error: 'Empty response from OpenAI.' });

    return res.status(200).json({ criteria: parseCriteria(text) });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'OpenAI criteria generation failed.',
    });
  }
}

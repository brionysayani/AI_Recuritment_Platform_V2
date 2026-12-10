type JsonRecord = Record<string, unknown>;

export interface EducationDisplayItem {
  title: string;
  meta?: string;
}

export interface CompanyDisplayItem {
  role?: string;
  company: string;
  duration?: string;
}

export interface ProjectDisplayItem {
  name: string;
  description?: string;
  technologies: string[];
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function tryParseJson(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function expandInput(input: unknown): unknown[] {
  if (input == null) return [];
  if (Array.isArray(input)) {
    return input.flatMap((item) => expandInput(typeof item === 'string' ? tryParseJson(item) : item));
  }
  if (typeof input === 'string') {
    const parsed = tryParseJson(input);
    return parsed === input ? [input] : expandInput(parsed);
  }
  return [input];
}

function compactJoin(values: string[], separator = ', ') {
  return values.filter(Boolean).join(separator);
}

function formatDateRange(record: JsonRecord) {
  const start = asString(record.start_date);
  const end = asString(record.end_date);
  return start || end ? `${start || 'Unknown'} - ${end || 'Present'}` : '';
}

export function formatEducation(input: unknown): EducationDisplayItem[] {
  return expandInput(input)
    .map((item) => {
      if (isRecord(item)) {
        const title = compactJoin([
          asString(item.degree),
          asString(item.field),
        ], ' in ');
        const meta = compactJoin([
          asString(item.institution),
          asString(item.year),
        ]);
        return {
          title: title || meta || 'Education',
          meta: title ? meta : undefined,
        };
      }

      const text = asString(item);
      return text ? { title: text } : null;
    })
    .filter((item): item is EducationDisplayItem => Boolean(item));
}

export function formatCompanies(input: unknown): CompanyDisplayItem[] {
  return expandInput(input)
    .map((item): CompanyDisplayItem | null => {
      if (isRecord(item)) {
        const company = asString(item.company) || asString(item.name);
        const role = asString(item.role) || asString(item.title);
        const duration = asString(item.duration) || formatDateRange(item);
        return company || role
          ? { company: company || 'Company not specified', role, duration }
          : null;
      }

      const text = asString(item);
      return text ? { company: text } : null;
    })
    .filter((item): item is CompanyDisplayItem => Boolean(item));
}

export function formatProjects(input: unknown): ProjectDisplayItem[] {
  return expandInput(input)
    .map((item): ProjectDisplayItem | null => {
      if (isRecord(item)) {
        const technologies = Array.isArray(item.technologies)
          ? item.technologies.map(asString).filter(Boolean)
          : [];
        const name = asString(item.name) || asString(item.project) || 'Project';
        const description = asString(item.description);
        return { name, description, technologies };
      }

      const text = asString(item);
      return text ? { name: text, technologies: [] } : null;
    })
    .filter((item): item is ProjectDisplayItem => Boolean(item));
}

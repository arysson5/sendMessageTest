import { config } from '../../config';

const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function extractTemplateVariables(template: string): string[] {
  const variables = new Set<string>();
  for (const match of template.matchAll(VARIABLE_PATTERN)) {
    variables.add(match[1]);
  }
  return [...variables];
}

export function normalizeVariableValue(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > config.maxVariableValueLength) {
      return null;
    }
    return trimmed;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    const normalized = String(value);
    return normalized.length > config.maxVariableValueLength ? null : normalized;
  }

  return null;
}

export function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(VARIABLE_PATTERN, (_, key: string) => variables[key] ?? '');
}

export function missingVariables(
  required: string[],
  variables: Record<string, unknown> | undefined,
): string[] {
  return required.filter((name) => normalizeVariableValue(variables?.[name]) === null);
}

// Cuida do texto da campanha: descobre {{variavel}}, valida o valor e interpola a mensagem final.

import { config } from '../../config';

// Captura {{nome}}, {{ pedido }} etc.
const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

// Lista as variáveis obrigatórias do template, sem repetir.
export function extractTemplateVariables(template: string): string[] {
  const variables = new Set<string>();
  for (const match of template.matchAll(VARIABLE_PATTERN)) {
    variables.add(match[1]);
  }
  return [...variables];
}

// Converte o valor da planilha para texto. Vazio, objeto ou acima do limite vira null = inválido.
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

  // Número e boolean da planilha viram string, ex: pedido 123.
  if (typeof value === 'number' || typeof value === 'boolean') {
    const normalized = String(value);
    return normalized.length > config.maxVariableValueLength ? null : normalized;
  }

  return null;
}

export function isBlankVariable(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim().length === 0)
  );
}

// Troca {{chave}} pelo valor do contato. É isso que o provedor recebe em body.
export function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(VARIABLE_PATTERN, (_, key: string) => variables[key] ?? '');
}

// Devolve quais variáveis obrigatórias o contato não preencheu.
export function missingVariables(
  required: string[],
  variables: Record<string, unknown> | undefined,
): string[] {
  return required.filter((name) => isBlankVariable(variables?.[name]));
}

// Valor presente, mas inutilizável: objeto, array ou texto acima do limite.
export function invalidVariables(
  required: string[],
  variables: Record<string, unknown> | undefined,
): string[] {
  return required.filter((name) => {
    const value = variables?.[name];
    return !isBlankVariable(value) && normalizeVariableValue(value) === null;
  });
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

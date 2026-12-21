// Separa a lista da planilha em aceitos e rejeitados.
// A campanha segue com os válidos; o cliente recebe o motivo de cada linha ruim.

import { normalizePhone } from './phone';
import { missingVariables, normalizeVariableValue } from './template';

export type IncomingContact = {
  phone?: unknown;
  variables?: Record<string, unknown>;
};

export type RejectedContact = {
  index: number; // posição original na lista enviada
  phone: unknown;
  reason: string;
  details?: Record<string, unknown>;
};

export type AcceptedContact = {
  phone: string;
  variables: Record<string, string>;
};

export function classifyContacts(
  contacts: IncomingContact[],
  requiredVariables: string[],
): { accepted: AcceptedContact[]; rejected: RejectedContact[] } {
  const accepted: AcceptedContact[] = [];
  const rejected: RejectedContact[] = [];
  const seenPhones = new Set<string>();

  contacts.forEach((contact, index) => {
    // 1) Telefone inválido, ausente ou terminado em 0000.
    const phoneResult = normalizePhone(contact?.phone);
    if (!phoneResult.ok) {
      rejected.push({
        index,
        phone: contact?.phone ?? null,
        reason: phoneResult.reason,
      });
      return;
    }

    // 2) Falta alguma {{variavel}} do template.
    const missing = missingVariables(requiredVariables, contact.variables);
    if (missing.length > 0) {
      rejected.push({
        index,
        phone: phoneResult.phone,
        reason: 'missing_variable',
        details: { missing },
      });
      return;
    }

    // 3) Telefone repetido na mesma campanha: o primeiro válido fica.
    if (seenPhones.has(phoneResult.phone)) {
      rejected.push({
        index,
        phone: phoneResult.phone,
        reason: 'duplicate_phone',
      });
      return;
    }

    // Guarda só as variáveis que o template realmente usa.
    const variables: Record<string, string> = {};
    for (const name of requiredVariables) {
      variables[name] = normalizeVariableValue(contact.variables?.[name]) as string;
    }

    seenPhones.add(phoneResult.phone);
    accepted.push({ phone: phoneResult.phone, variables });
  });

  return { accepted, rejected };
}

import { normalizePhone } from './phone';
import { missingVariables, normalizeVariableValue } from './template';

export type IncomingContact = {
  phone?: unknown;
  variables?: Record<string, unknown>;
};

export type RejectedContact = {
  index: number;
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
    const phoneResult = normalizePhone(contact?.phone);
    if (!phoneResult.ok) {
      rejected.push({
        index,
        phone: contact?.phone ?? null,
        reason: phoneResult.reason,
      });
      return;
    }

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

    if (seenPhones.has(phoneResult.phone)) {
      rejected.push({
        index,
        phone: phoneResult.phone,
        reason: 'duplicate_phone',
      });
      return;
    }

    const variables: Record<string, string> = {};
    for (const name of requiredVariables) {
      variables[name] = normalizeVariableValue(contact.variables?.[name]) as string;
    }

    seenPhones.add(phoneResult.phone);
    accepted.push({ phone: phoneResult.phone, variables });
  });

  return { accepted, rejected };
}

export type PhoneValidation =
  | { ok: true; phone: string }
  | { ok: false; reason: 'missing_phone' | 'invalid_phone' | 'invalid_number' };

export function normalizePhone(raw: unknown): PhoneValidation {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, reason: 'missing_phone' };
  }

  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { ok: false, reason: 'invalid_phone' };
  }

  const digits = String(raw).replace(/\D/g, '');

  if (digits.length === 0) {
    return { ok: false, reason: 'missing_phone' };
  }

  if (digits.length < 10 || digits.length > 15) {
    return { ok: false, reason: 'invalid_phone' };
  }

  if (digits.endsWith('0000')) {
    return { ok: false, reason: 'invalid_number' };
  }

  return { ok: true, phone: digits };
}

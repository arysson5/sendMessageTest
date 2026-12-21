// Normaliza e valida o telefone no cadastro.
// Se a regra de dígitos mudar, este é o arquivo.

export type PhoneValidation =
  | { ok: true; phone: string }
  | { ok: false; reason: 'missing_phone' | 'invalid_phone' | 'invalid_number' };

export function normalizePhone(raw: unknown): PhoneValidation {
  // Planilha sem telefone.
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, reason: 'missing_phone' };
  }

  // Aceita string ou número; qualquer outro tipo é inválido.
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { ok: false, reason: 'invalid_phone' };
  }

  // Remove máscara: +55 11 98888-1111 vira 5511988881111.
  const digits = String(raw).replace(/\D/g, '');

  if (digits.length === 0) {
    return { ok: false, reason: 'missing_phone' };
  }

  // Faixa aceita hoje: 10 a 15 dígitos.
  if (digits.length < 10 || digits.length > 15) {
    return { ok: false, reason: 'invalid_phone' };
  }

  // O fake provider recusa número terminado em 0000. Rejeitamos já no cadastro.
  if (digits.endsWith('0000')) {
    return { ok: false, reason: 'invalid_number' };
  }

  return { ok: true, phone: digits };
}

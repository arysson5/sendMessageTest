// Regras puras de status e retry.
// O webhook usa resolveNextStatus; o worker usa backoffDelayMs.

import { MessageStatus } from '@prisma/client';

// Ordem de sucesso: sent (1) < delivered (2) < read (3).
// Evento atrasado só avança se o rank for maior.
const SUCCESS_RANK: Partial<Record<MessageStatus, number>> = {
  sent: 1,
  delivered: 2,
  read: 3,
};

export type WebhookStatus = 'delivered' | 'read' | 'failed';

// Decide o próximo status da mensagem a partir do webhook.
// null = evento ignorado: não rebaixa e não muda nada.
export function resolveNextStatus(
  current: MessageStatus,
  incoming: WebhookStatus,
): MessageStatus | null {
  // Webhook só vale depois que o provedor aceitou o envio.
  if (current === 'pending' || current === 'sending') {
    return null;
  }

  if (incoming === 'failed') {
    // Depois de delivered ou read, failed tardio não vale.
    // Se já está failed, também ignora.
    if (current === 'delivered' || current === 'read' || current === 'failed') {
      return null;
    }
    return 'failed';
  }

  const currentRank = SUCCESS_RANK[current] ?? 0;
  const incomingRank = SUCCESS_RANK[incoming] ?? 0;

  // read pode chegar antes de delivered. Só avança, nunca volta.
  if (incomingRank > currentRank) {
    return incoming;
  }

  return null;
}

// Backoff exponencial: tentativa 1 espera 1x base, 2 espera 2x, 5 espera 16x.
export function backoffDelayMs(attemptCount: number, baseMs: number): number {
  const exponent = Math.max(attemptCount - 1, 0);
  return baseMs * 2 ** exponent;
}

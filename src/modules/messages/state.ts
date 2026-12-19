import { MessageStatus } from '@prisma/client';

const SUCCESS_RANK: Partial<Record<MessageStatus, number>> = {
  sent: 1,
  delivered: 2,
  read: 3,
};

export type WebhookStatus = 'delivered' | 'read' | 'failed';

export function resolveNextStatus(
  current: MessageStatus,
  incoming: WebhookStatus,
): MessageStatus | null {
  if (incoming === 'failed') {
    if (current === 'delivered' || current === 'read' || current === 'failed') {
      return null;
    }
    return 'failed';
  }

  const currentRank = SUCCESS_RANK[current] ?? 0;
  const incomingRank = SUCCESS_RANK[incoming] ?? 0;

  if (incomingRank > currentRank) {
    return incoming;
  }

  return null;
}

export function backoffDelayMs(attemptCount: number, baseMs: number): number {
  const exponent = Math.max(attemptCount - 1, 0);
  return baseMs * 2 ** exponent;
}

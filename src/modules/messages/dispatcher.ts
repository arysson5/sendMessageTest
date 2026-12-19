import { MessageStatus } from '@prisma/client';
import { config } from '../../config';
import { prisma } from '../../infra/prisma/client';
import {
  getProvider,
  getProviderErrorMessage,
  getProviderErrorStatus,
} from '../../infra/provider';
import { refreshCampaignCompletion } from '../campaigns/service';
import { backoffDelayMs } from './state';

type ClaimedMessage = {
  id: string;
  campaignId: string;
  phone: string;
  body: string;
  attemptCount: number;
};

export async function claimMessages(limit: number): Promise<ClaimedMessage[]> {
  const now = new Date();
  const lockExpiredBefore = new Date(now.getTime() - config.workerLockTimeoutMs);

  return prisma.$transaction(async (tx) => {
    return tx.$queryRaw<ClaimedMessage[]>`
      WITH next_jobs AS (
        SELECT id
        FROM messages
        WHERE (
          status = 'pending'
          AND (next_attempt_at IS NULL OR next_attempt_at <= (${now} AT TIME ZONE 'UTC'))
        ) OR (
          status = 'sending'
          AND locked_at IS NOT NULL
          AND locked_at < (${lockExpiredBefore} AT TIME ZONE 'UTC')
        )
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      UPDATE messages AS m
      SET
        status = 'sending',
        locked_at = (${now} AT TIME ZONE 'UTC'),
        attempt_count = m.attempt_count + 1,
        updated_at = (${now} AT TIME ZONE 'UTC')
      FROM next_jobs
      WHERE m.id = next_jobs.id
      RETURNING
        m.id,
        m.campaign_id AS "campaignId",
        m.phone,
        m.body,
        m.attempt_count AS "attemptCount"
    `;
  });
}

async function markSent(message: ClaimedMessage, providerMessageId: string) {
  await prisma.message.updateMany({
    where: { id: message.id, status: MessageStatus.sending },
    data: {
      status: MessageStatus.sent,
      providerMessageId,
      sentAt: new Date(),
      lockedAt: null,
      nextAttemptAt: null,
      failureReason: null,
    },
  });

  await prisma.message.updateMany({
    where: { id: message.id, providerMessageId: null },
    data: { providerMessageId },
  });
}

async function markFailed(message: ClaimedMessage, reason: string) {
  await prisma.message.updateMany({
    where: {
      id: message.id,
      status: { in: [MessageStatus.sending, MessageStatus.pending] },
    },
    data: {
      status: MessageStatus.failed,
      failureReason: reason,
      failedAt: new Date(),
      lockedAt: null,
      nextAttemptAt: null,
    },
  });
}

async function scheduleRetry(message: ClaimedMessage, reason: string) {
  const delay = backoffDelayMs(message.attemptCount, config.retryBackoffBaseMs);
  await prisma.message.updateMany({
    where: { id: message.id, status: MessageStatus.sending },
    data: {
      status: MessageStatus.pending,
      failureReason: reason,
      lockedAt: null,
      nextAttemptAt: new Date(Date.now() + delay),
    },
  });
}

export async function processMessage(message: ClaimedMessage): Promise<void> {
  if (!message.body || message.body.trim().length === 0) {
    await markFailed(message, 'invalid_payload');
    await refreshCampaignCompletion(message.campaignId);
    return;
  }

  try {
    const result = await getProvider().sendMessage({
      to: message.phone,
      body: message.body,
    });
    await markSent(message, result.providerMessageId);
  } catch (error) {
    const status = getProviderErrorStatus(error);
    const reason = getProviderErrorMessage(error);

    if (status === 400) {
      await markFailed(message, reason || 'invalid_payload');
    } else if (message.attemptCount >= config.maxSendAttempts) {
      const finalReason =
        status === 503 ? reason || 'provider_unavailable' : 'unexpected_provider_error';
      await markFailed(message, finalReason);
    } else {
      const retryReason =
        status === 503 ? reason || 'provider_unavailable' : 'unexpected_provider_error';
      await scheduleRetry(message, retryReason);
    }
  } finally {
    await refreshCampaignCompletion(message.campaignId);
  }
}

export async function dispatchPendingMessages(limit = config.workerConcurrency): Promise<number> {
  const claimed = await claimMessages(limit);
  await Promise.all(claimed.map((message) => processMessage(message)));
  return claimed.length;
}

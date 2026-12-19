import { MessageStatus, Prisma } from '@prisma/client';
import { config } from '../../config';
import { prisma } from '../../infra/prisma/client';
import { AppError } from '../../lib/errors';
import { refreshCampaignCompletion } from '../campaigns/service';
import { resolveNextStatus, WebhookStatus } from '../messages/state';

const ALLOWED_STATUSES: WebhookStatus[] = ['delivered', 'read', 'failed'];

export type ProviderWebhookPayload = {
  event_id?: unknown;
  provider_message_id?: unknown;
  status?: unknown;
};

function parsePayload(payload: ProviderWebhookPayload) {
  const eventId = typeof payload.event_id === 'string' ? payload.event_id.trim() : '';
  const providerMessageId =
    typeof payload.provider_message_id === 'string' ? payload.provider_message_id.trim() : '';
  const status = typeof payload.status === 'string' ? payload.status.trim() : '';

  if (
    !eventId ||
    !providerMessageId ||
    eventId.length > config.maxWebhookIdLength ||
    providerMessageId.length > config.maxWebhookIdLength ||
    !ALLOWED_STATUSES.includes(status as WebhookStatus)
  ) {
    throw new AppError(400, 'invalid_webhook_payload', 'Payload do webhook inválido.', {
      expected: {
        event_id: 'string',
        provider_message_id: 'string',
        status: ALLOWED_STATUSES,
      },
    });
  }

  return {
    eventId,
    providerMessageId,
    status: status as WebhookStatus,
  };
}

export async function handleProviderWebhook(payload: ProviderWebhookPayload) {
  const parsed = parsePayload(payload);

  const existing = await prisma.webhookEvent.findUnique({
    where: { eventId: parsed.eventId },
  });

  if (existing) {
    return { status: 'duplicate', eventId: parsed.eventId };
  }

  const message = await prisma.message.findUnique({
    where: { providerMessageId: parsed.providerMessageId },
  });

  if (!message) {
    await persistEvent(parsed, payload, 'ignored');
    return { status: 'ignored', eventId: parsed.eventId };
  }

  const nextStatus = resolveNextStatus(message.status, parsed.status);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({
        data: {
          eventId: parsed.eventId,
          providerMessageId: parsed.providerMessageId,
          status: parsed.status,
          payload: payload as Prisma.InputJsonValue,
          result: nextStatus ? 'processed' : 'ignored',
        },
      });

      if (!nextStatus) {
        return;
      }

      const data: Prisma.MessageUpdateInput = {
        status: nextStatus,
      };

      if (nextStatus === 'delivered') {
        data.deliveredAt = new Date();
      }
      if (nextStatus === 'read') {
        data.readAt = new Date();
        if (!message.deliveredAt) {
          data.deliveredAt = new Date();
        }
      }
      if (nextStatus === 'failed') {
        data.failedAt = new Date();
        data.failureReason = 'provider_failed';
      }

      await tx.message.update({
        where: { id: message.id },
        data,
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { status: 'duplicate', eventId: parsed.eventId };
    }
    throw error;
  }

  await refreshCampaignCompletion(message.campaignId);

  return {
    status: nextStatus ? 'processed' : 'ignored',
    eventId: parsed.eventId,
    messageStatus: nextStatus ?? message.status,
  };
}

async function persistEvent(
  parsed: { eventId: string; providerMessageId: string; status: string },
  payload: ProviderWebhookPayload,
  result: string,
) {
  try {
    await prisma.webhookEvent.create({
      data: {
        eventId: parsed.eventId,
        providerMessageId: parsed.providerMessageId,
        status: parsed.status,
        payload: payload as Prisma.InputJsonValue,
        result,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return;
    }
    throw error;
  }
}

export function isTerminalSuccess(status: MessageStatus): boolean {
  return status === 'delivered' || status === 'read';
}

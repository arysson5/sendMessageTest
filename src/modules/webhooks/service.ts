// Recebe o aviso do provedor e atualiza o status da mensagem.
// Regras importantes: event_id repetido não processa de novo; evento atrasado não rebaixa status.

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

// Valida o contrato do provedor. Qualquer campo ausente, longo demais ou status estranho vira 400.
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

  // Idempotência: o mesmo event_id já visto devolve duplicate e não mexe na mensagem.
  const existing = await prisma.webhookEvent.findUnique({
    where: { eventId: parsed.eventId },
  });

  if (existing) {
    return { status: 'duplicate', eventId: parsed.eventId };
  }

  // O webhook chega com o id que o provedor devolveu no envio.
  const message = await prisma.message.findUnique({
    where: { providerMessageId: parsed.providerMessageId },
  });

  // Id desconhecido: registra o evento como ignored e responde 200, para o provedor não ficar reenviando.
  if (!message) {
    await persistEvent(parsed, payload, 'ignored');
    return { status: 'ignored', eventId: parsed.eventId };
  }

  let nextStatus: MessageStatus | null = null;
  let currentStatus = message.status;

  try {
    await prisma.$transaction(async (tx) => {
      // Trava a linha para dois webhooks simultâneos não se atropelarem.
      await tx.$queryRaw`SELECT id FROM messages WHERE id = ${message.id} FOR UPDATE`;
      const locked = await tx.message.findUniqueOrThrow({ where: { id: message.id } });
      currentStatus = locked.status;
      nextStatus = resolveNextStatus(locked.status, parsed.status);

      // Grava o evento e, se couber, atualiza a mensagem na mesma transação.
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
      // read pode pular delivered. Nesse caso preenche deliveredAt também.
      if (nextStatus === 'read') {
        data.readAt = new Date();
        if (!locked.deliveredAt) {
          data.deliveredAt = new Date();
        }
      }
      if (nextStatus === 'failed') {
        data.failedAt = new Date();
        data.failureReason = 'provider_failed';
      }

      await tx.message.update({
        where: { id: locked.id },
        data,
      });
    });
  } catch (error) {
    // Corrida: dois webhooks iguais ao mesmo tempo. O unique de event_id vira duplicate.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { status: 'duplicate', eventId: parsed.eventId };
    }
    throw error;
  }

  await refreshCampaignCompletion(message.campaignId);

  return {
    status: nextStatus ? 'processed' : 'ignored',
    eventId: parsed.eventId,
    messageStatus: nextStatus ?? currentStatus,
  };
}

// Usado quando não existe mensagem para o provider_message_id.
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

// Atalho: delivered e read são sucesso final da mensagem. Hoje nenhum fluxo chama esta função.
export function isTerminalSuccess(status: MessageStatus): boolean {
  return status === 'delivered' || status === 'read';
}

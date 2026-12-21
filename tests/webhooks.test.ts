// Testes do webhook: idempotência, ordem dos eventos, id desconhecido e payload inválido.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { prisma } from '../src/infra/prisma/client';
import {
  createTestApp,
  drainQueue,
  resetDatabase,
  restoreProvider,
  sampleCampaign,
} from './helpers';

describe('webhooks do provedor', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    restoreProvider();
    await app.close();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    restoreProvider();
    await resetDatabase();
  });

  // Cria, inicia e drena a fila para obter uma mensagem já sent, com providerMessageId.
  async function sentMessage() {
    const created = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: {
        ...sampleCampaign,
        contacts: [sampleCampaign.contacts[0]],
      },
    });
    const campaignId = created.json().campaign.id as string;
    await app.inject({ method: 'POST', url: `/campaigns/${campaignId}/send` });
    await drainQueue();
    const message = await prisma.message.findFirstOrThrow({ where: { campaignId } });
    return { campaignId, message };
  }

  // read chega primeiro, o mesmo event_id é ignorado na segunda vez,
  // e delivered atrasado não rebaixa o status.
  it('é idempotente e aceita read antes de delivered', async () => {
    const { campaignId, message } = await sentMessage();

    const read = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_read',
        provider_message_id: message.providerMessageId,
        status: 'read',
      },
    });
    expect(read.statusCode).toBe(200);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_read',
        provider_message_id: message.providerMessageId,
        status: 'read',
      },
    });
    expect(duplicate.json().status).toBe('duplicate');

    const lateDelivered = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_delivered_late',
        provider_message_id: message.providerMessageId,
        status: 'delivered',
      },
    });
    expect(lateDelivered.statusCode).toBe(200);

    const current = await prisma.message.findUniqueOrThrow({ where: { id: message.id } });
    expect(current.status).toBe('read');

    const details = await app.inject({ method: 'GET', url: `/campaigns/${campaignId}` });
    expect(details.json().totals.read).toBe(1);
    expect(details.json().totals.delivered).toBe(0);
  });

  // failed depois de delivered é ignorado. Id inexistente responde ignored com 200.
  it('ignora failed tardio depois de delivered e registra evento desconhecido', async () => {
    const { message } = await sentMessage();

    await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_delivered',
        provider_message_id: message.providerMessageId,
        status: 'delivered',
      },
    });

    await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_failed_late',
        provider_message_id: message.providerMessageId,
        status: 'failed',
      },
    });

    const current = await prisma.message.findUniqueOrThrow({ where: { id: message.id } });
    expect(current.status).toBe('delivered');

    const unknown = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_unknown',
        provider_message_id: 'pm_missing',
        status: 'delivered',
      },
    });
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json().status).toBe('ignored');
  });

  it('rejeita payload inválido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: { event_id: 'evt_bad' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('invalid_webhook_payload');
  });

  it('rejeita identificadores acima do tamanho máximo', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: `evt_${'a'.repeat(200)}`,
        provider_message_id: 'pm_ok',
        status: 'delivered',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('invalid_webhook_payload');
  });

  it('rejeita status fora do contrato com o mesmo código de payload inválido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/provider',
      payload: {
        event_id: 'evt_status_sent',
        provider_message_id: 'pm_ok',
        status: 'sent',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('invalid_webhook_payload');
  });
});

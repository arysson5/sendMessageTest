// Testes do worker simulado: retry 503, falha definitiva 400 e esgotamento de tentativas.
// mockProvider troca o fakeProvider para o resultado ser determinístico.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { prisma } from '../src/infra/prisma/client';
import {
  createTestApp,
  drainQueue,
  mockProvider,
  resetDatabase,
  restoreProvider,
  sampleCampaign,
} from './helpers';

function providerError(status: number, message: string) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

describe('envio e retries', () => {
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

  async function createAndStart() {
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
    return campaignId;
  }

  // Duas falhas 503 e depois sucesso: a mensagem termina sent com 3 tentativas.
  it('repete falha 503 e conclui no sucesso seguinte', async () => {
    let calls = 0;
    mockProvider(async () => {
      calls += 1;
      if (calls < 3) {
        throw providerError(503, 'provider_unavailable');
      }
      return { providerMessageId: 'pm_retry_ok' };
    });

    const campaignId = await createAndStart();
    await drainQueue();

    const message = await prisma.message.findFirstOrThrow({ where: { campaignId } });
    expect(calls).toBe(3);
    expect(message.status).toBe('sent');
    expect(message.providerMessageId).toBe('pm_retry_ok');
    expect(message.attemptCount).toBe(3);
  });

  // 400 não entra em retry.
  it('não repete falha 400 do provedor', async () => {
    let calls = 0;
    mockProvider(async () => {
      calls += 1;
      throw providerError(400, 'invalid_number');
    });

    const campaignId = await createAndStart();
    await drainQueue();

    const message = await prisma.message.findFirstOrThrow({ where: { campaignId } });
    expect(calls).toBe(1);
    expect(message.status).toBe('failed');
    expect(message.failureReason).toBe('invalid_number');
  });

  // 503 contínuo até MAX_SEND_ATTEMPTS: failed com o motivo visível na listagem.
  it('marca failed depois de esgotar os retries de 503', async () => {
    mockProvider(async () => {
      throw providerError(503, 'provider_unavailable');
    });

    const campaignId = await createAndStart();
    await drainQueue(30);

    const message = await prisma.message.findFirstOrThrow({ where: { campaignId } });
    expect(message.status).toBe('failed');
    expect(message.failureReason).toBe('provider_unavailable');
    expect(message.attemptCount).toBe(5);

    const failed = await app.inject({
      method: 'GET',
      url: `/campaigns/${campaignId}/messages?status=failed`,
    });
    expect(failed.json().data[0].failureReason).toBe('provider_unavailable');
  });
});

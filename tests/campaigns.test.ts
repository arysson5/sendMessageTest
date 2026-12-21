// Testes HTTP do cadastro, start, interpolação e totais.
// Precisam de PostgreSQL. Pare o worker do Docker antes de rodar, senão ele consome a mesma fila.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { prisma } from '../src/infra/prisma/client';
import { createTestApp, drainQueue, resetDatabase, restoreProvider, sampleCampaign } from './helpers';

describe('campanhas', () => {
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

  // Dois válidos entram; duplicado, 0000, telefone vazio e variável faltando saem no relatório.
  it('cria campanha com aceitação parcial e relatório de rejeitados', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: {
        name: 'Campanha suja',
        template: sampleCampaign.template,
        contacts: [
          ...sampleCampaign.contacts,
          { phone: '5511988881111', variables: { nome: 'Clone', pedido: '1' } },
          { phone: '5511988880000', variables: { nome: 'Zero', pedido: '2' } },
          { phone: '', variables: { nome: 'Sem fone', pedido: '3' } },
          { phone: '5511988884444', variables: { nome: 'Sem pedido' } },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.accepted).toHaveLength(2);
    expect(body.rejected.map((item: { reason: string }) => item.reason)).toEqual([
      'duplicate_phone',
      'invalid_number',
      'missing_phone',
      'missing_variable',
    ]);
  });

  it('recusa campanha sem contato válido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: {
        name: 'Inválida',
        template: sampleCampaign.template,
        contacts: [{ phone: '000', variables: { nome: 'A', pedido: '1' } }],
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('no_valid_contacts');
  });

  // Start responde 202, segundo start responde 409, fila envia e a campanha fecha completed.
  it('inicia o envio, interpola e impede segundo start', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: sampleCampaign,
    });
    const campaignId = created.json().campaign.id;

    const started = await app.inject({
      method: 'POST',
      url: `/campaigns/${campaignId}/send`,
    });
    expect(started.statusCode).toBe(202);

    const conflict = await app.inject({
      method: 'POST',
      url: `/campaigns/${campaignId}/send`,
    });
    expect(conflict.statusCode).toBe(409);

    await drainQueue();

    const messages = await app.inject({
      method: 'GET',
      url: `/campaigns/${campaignId}/messages`,
    });
    const payload = messages.json();
    expect(payload.total).toBe(2);
    expect(payload.data.some((item: { body: string }) => item.body.includes('Olá Ana'))).toBe(true);
    expect(payload.data.every((item: { status: string; providerMessageId: string }) => item.status === 'sent' && item.providerMessageId)).toBe(true);

    const details = await app.inject({
      method: 'GET',
      url: `/campaigns/${campaignId}`,
    });
    expect(details.json().totals.sent).toBe(2);
    expect(details.json().status).toBe('completed');
  });

  it('recusa campanha acima do limite de contatos', async () => {
    const contacts = Array.from({ length: 10_001 }, (_, index) => ({
      phone: `5511988${String(index).padStart(6, '0')}`,
      variables: { nome: 'Ana', pedido: '1' },
    }));

    const response = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: {
        name: 'Campanha grande',
        template: sampleCampaign.template,
        contacts,
      },
    });

    expect(response.statusCode).toBe(400);
  });

  it('rejeita id malformado, query inválida e starts simultâneos', async () => {
    const invalidId = await app.inject({ method: 'GET', url: '/campaigns/abc' });
    expect(invalidId.statusCode).toBe(400);
    expect(invalidId.json().error).toBe('invalid_campaign_id');

    const created = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: sampleCampaign,
    });
    const campaignId = created.json().campaign.id as string;

    const invalidQuery = await app.inject({
      method: 'GET',
      url: `/campaigns/${campaignId}/messages?status=foo`,
    });
    expect(invalidQuery.statusCode).toBe(400);
    expect(invalidQuery.json().error).toBe('invalid_query');

    const [first, second] = await Promise.all([
      app.inject({ method: 'POST', url: `/campaigns/${campaignId}/send` }),
      app.inject({ method: 'POST', url: `/campaigns/${campaignId}/send` }),
    ]);
    const statuses = [first.statusCode, second.statusCode].sort();
    expect(statuses).toEqual([202, 409]);
  });

  it('aceita a campanha e rejeita só as linhas malformadas', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/campaigns',
      payload: {
        name: 'Linhas ruins',
        template: sampleCampaign.template,
        contacts: [
          sampleCampaign.contacts[0],
          'nao-e-objeto',
          { phone: '5511988885555', variables: 'nome=Ana' },
          { phone: '5511988886666', variables: { nome: { x: 1 }, pedido: '9' } },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().accepted).toHaveLength(1);
    expect(response.json().rejected.map((item: { reason: string }) => item.reason)).toEqual([
      'invalid_contact',
      'invalid_variables',
      'invalid_variable',
    ]);
  });
});

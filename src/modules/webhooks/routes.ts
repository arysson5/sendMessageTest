// Entrada HTTP do provedor.
// O schema do Fastify é propositalmente aberto: a validação fina fica em service.ts,
// para o erro sair no formato { error: invalid_webhook_payload }.

import { FastifyInstance } from 'fastify';
import { handleProviderWebhook } from './service';

export async function webhookRoutes(app: FastifyInstance) {
  // O provedor avisa delivered, read ou failed. A API responde 200 mesmo em duplicate/ignored.
  app.post('/webhooks/provider', {
    schema: {
      tags: ['webhooks'],
      summary: 'Recebe atualizações de status do provedor',
      body: {
        type: 'object',
        additionalProperties: true,
      },
    },
  }, async (request) => {
    return handleProviderWebhook((request.body ?? {}) as Record<string, unknown>);
  });
}

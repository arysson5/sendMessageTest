import { FastifyInstance } from 'fastify';
import { handleProviderWebhook } from './service';

export async function webhookRoutes(app: FastifyInstance) {
  app.post('/webhooks/provider', {
    schema: {
      tags: ['webhooks'],
      summary: 'Recebe atualizações de status do provedor',
      body: {
        type: 'object',
        required: ['event_id', 'provider_message_id', 'status'],
        properties: {
          event_id: { type: 'string' },
          provider_message_id: { type: 'string' },
          status: { type: 'string', enum: ['delivered', 'read', 'failed'] },
        },
      },
    },
  }, async (request) => {
    return handleProviderWebhook((request.body ?? {}) as Record<string, unknown>);
  });
}

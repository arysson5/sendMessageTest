import { FastifyInstance } from 'fastify';
import { config } from '../../config';
import { handleProviderWebhook } from './service';

export async function webhookRoutes(app: FastifyInstance) {
  app.post('/webhooks/provider', {
    schema: {
      tags: ['webhooks'],
      summary: 'Recebe atualizações de status do provedor',
      body: {
        type: 'object',
        properties: {
          event_id: { type: 'string', maxLength: config.maxWebhookIdLength },
          provider_message_id: { type: 'string', maxLength: config.maxWebhookIdLength },
          status: { type: 'string', enum: ['delivered', 'read', 'failed'] },
        },
      },
    },
  }, async (request) => {
    return handleProviderWebhook((request.body ?? {}) as Record<string, unknown>);
  });
}

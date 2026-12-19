import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { createCampaign, startCampaign } from './service';

const createCampaignSchema = z.object({
  name: z.string(),
  template: z.string(),
  contacts: z.array(
    z.object({
      phone: z.unknown().optional(),
      variables: z.record(z.unknown()).optional(),
    }),
  ),
});

export async function campaignRoutes(app: FastifyInstance) {
  app.post('/campaigns', {
    schema: {
      tags: ['campaigns'],
      summary: 'Cria uma campanha e cadastra os contatos',
      body: {
        type: 'object',
        required: ['name', 'template', 'contacts'],
        properties: {
          name: { type: 'string' },
          template: { type: 'string' },
          contacts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                phone: {},
                variables: { type: 'object', additionalProperties: true },
              },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    const parsed = createCampaignSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'invalid_payload', 'Payload de criação inválido.', parsed.error.flatten());
    }

    const result = await createCampaign(parsed.data);
    return reply.code(201).send(result);
  });

  app.post('/campaigns/:id/send', {
    schema: {
      tags: ['campaigns'],
      summary: 'Inicia o envio assíncrono da campanha',
      params: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = await startCampaign(id);
    return reply.code(202).send(result);
  });
}

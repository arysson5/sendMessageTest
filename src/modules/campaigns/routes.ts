import { MessageStatus } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../../config';
import { AppError } from '../../lib/errors';
import {
  createCampaign,
  getCampaign,
  listCampaignMessages,
  startCampaign,
} from './service';

const createCampaignSchema = z.object({
  name: z.string().max(config.maxCampaignNameLength),
  template: z.string().max(config.maxTemplateLength),
  contacts: z
    .array(
      z.object({
        phone: z.unknown().optional(),
        variables: z.record(z.unknown()).optional(),
      }),
    )
    .max(config.maxContactsPerCampaign),
});

const listQuerySchema = z.object({
  status: z.nativeEnum(MessageStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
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
          name: { type: 'string', maxLength: config.maxCampaignNameLength },
          template: { type: 'string', maxLength: config.maxTemplateLength },
          contacts: {
            type: 'array',
            maxItems: config.maxContactsPerCampaign,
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

  app.get('/campaigns/:id', {
    schema: {
      tags: ['campaigns'],
      summary: 'Consulta a campanha e os totais de envio',
      params: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
    },
  }, async (request) => {
    const { id } = request.params as { id: string };
    return getCampaign(id);
  });

  app.get('/campaigns/:id/messages', {
    schema: {
      tags: ['campaigns'],
      summary: 'Lista as mensagens da campanha, com motivo de falha',
      params: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
      querystring: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          page: { type: 'integer' },
          pageSize: { type: 'integer' },
        },
      },
    },
  }, async (request) => {
    const { id } = request.params as { id: string };
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new AppError(400, 'invalid_query', 'Parâmetros de listagem inválidos.', parsed.error.flatten());
    }
    return listCampaignMessages(id, parsed.data);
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

// Healthcheck usado para saber se a API e o PostgreSQL estão de pé.

import { FastifyInstance } from 'fastify';
import { prisma } from '../../infra/prisma/client';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/health', {
    schema: {
      tags: ['health'],
      summary: 'Verifica API e banco',
    },
  }, async (_request, reply) => {
    try {
      // SELECT 1 confirma que o banco responde.
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', db: 'up' };
    } catch {
      return reply.code(503).send({ status: 'error', db: 'down' });
    }
  });
}

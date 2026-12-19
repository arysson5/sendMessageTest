import { FastifyInstance } from 'fastify';
import { isAppError } from '../lib/errors';

export async function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => {
    if (isAppError(error)) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        details: error.details ?? {},
      });
    }

    if (error.validation) {
      return reply.code(400).send({
        error: 'invalid_payload',
        message: 'Payload inválido.',
        details: error.validation,
      });
    }

    app.log.error(error);
    return reply.code(500).send({
      error: 'internal_error',
      message: 'Erro interno inesperado.',
      details: {},
    });
  });
}

// Traduz qualquer erro da API para o JSON padrão:
// { error, message, details }
// Se for criar um código novo, lance AppError no service; este arquivo só formata a resposta.

import { FastifyInstance } from 'fastify';
import { isAppError } from '../lib/errors';

export async function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => {
    // Erro de regra de negócio: 400, 404, 409 etc.
    if (isAppError(error)) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        details: error.details ?? {},
      });
    }

    // Falha de schema do Fastify.
    if (error.validation) {
      return reply.code(400).send({
        error: 'invalid_payload',
        message: 'Payload inválido.',
        details: error.validation,
      });
    }

    // Rate limit estourou.
    if (error.statusCode === 429) {
      return reply.code(429).send({
        error: 'rate_limited',
        message: 'Limite de requisições excedido.',
        details: {},
      });
    }

    // Outros 4xx do Fastify, como body grande demais ou content-type inválido.
    if (typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({
        error: error.code ?? 'invalid_payload',
        message: error.message,
        details: {},
      });
    }

    // Erro inesperado: não vaza stack para o cliente.
    app.log.error(error);
    return reply.code(500).send({
      error: 'internal_error',
      message: 'Erro interno inesperado.',
      details: {},
    });
  });
}

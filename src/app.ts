// Monta a aplicação HTTP: segurança, documentação, tratamento de erro e rotas.
// O server.ts só chama buildApp() e coloca a API para escutar.

import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config, isProduction } from './config';
import { campaignRoutes } from './modules/campaigns/routes';
import { healthRoutes } from './modules/health/routes';
import { webhookRoutes } from './modules/webhooks/routes';
import { registerErrorHandler } from './plugins/error-handler';

export async function buildApp() {
  // bodyLimit impede payload maior que o teto configurado.
  const app = Fastify({
    logger: {
      level: config.logLevel,
    },
    bodyLimit: config.bodyLimitBytes,
  });

  // Helmet adiciona cabeçalhos HTTP de segurança. CSP só em produção.
  await app.register(helmet, {
    contentSecurityPolicy: isProduction(),
  });

  // Rate limit: acima do teto a API responde 429.
  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitWindowMs,
  });

  // Swagger fica disponível em /docs apenas fora de produção.
  if (!isProduction()) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: 'API de campanhas WhatsApp',
          description: 'Criação, envio e acompanhamento de campanhas em massa.',
          version: '1.0.0',
        },
      },
    });

    await app.register(swaggerUi, {
      routePrefix: '/docs',
    });
  }

  // Qualquer erro das rotas passa por este handler e sai no formato { error, message, details }.
  await registerErrorHandler(app);

  // Rotas do sistema: saúde, campanhas e webhook do provedor.
  await app.register(healthRoutes);
  await app.register(campaignRoutes);
  await app.register(webhookRoutes);

  return app;
}

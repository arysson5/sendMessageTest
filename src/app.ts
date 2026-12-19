import Fastify from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config } from './config';
import { campaignRoutes } from './modules/campaigns/routes';
import { healthRoutes } from './modules/health/routes';
import { webhookRoutes } from './modules/webhooks/routes';
import { registerErrorHandler } from './plugins/error-handler';

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: config.logLevel,
    },
  });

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

  await registerErrorHandler(app);
  await app.register(healthRoutes);
  await app.register(campaignRoutes);
  await app.register(webhookRoutes);

  return app;
}

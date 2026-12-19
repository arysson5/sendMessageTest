import Fastify from 'fastify';
import { config } from './config';
import { campaignRoutes } from './modules/campaigns/routes';
import { healthRoutes } from './modules/health/routes';
import { registerErrorHandler } from './plugins/error-handler';

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: config.logLevel,
    },
  });

  await registerErrorHandler(app);
  await app.register(healthRoutes);
  await app.register(campaignRoutes);

  return app;
}

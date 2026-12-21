// Processo da API. Não envia mensagem: só recebe HTTP.
// O envio de verdade acontece no worker.ts.

import { buildApp } from './app';
import { config } from './config';
import { prisma } from './infra/prisma/client';

async function main() {
  const app = await buildApp();

  // Encerramento limpo: fecha HTTP e desconecta o Prisma.
  const shutdown = async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // 0.0.0.0 permite acesso de fora do container Docker.
  await app.listen({ port: config.port, host: '0.0.0.0' });
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});

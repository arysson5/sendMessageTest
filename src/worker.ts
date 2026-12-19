import { config } from './config';
import { prisma } from './infra/prisma/client';
import { dispatchPendingMessages } from './modules/messages/dispatcher';

let running = true;

async function loop() {
  while (running) {
    try {
      const processed = await dispatchPendingMessages();
      if (processed === 0) {
        await sleep(config.workerPollIntervalMs);
      }
    } catch (error) {
      console.error('Falha no ciclo do worker', error);
      await sleep(config.workerPollIntervalMs);
    }
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function shutdown() {
  running = false;
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

loop().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});

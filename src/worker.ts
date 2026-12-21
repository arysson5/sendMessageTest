// Processo do worker. Fica em loop buscando mensagens pending e chamando o provedor.
// A API só enfileira; este arquivo é quem realmente envia.

import { config } from './config';
import { prisma } from './infra/prisma/client';
import { dispatchPendingMessages } from './modules/messages/dispatcher';

let running = true;

async function loop() {
  while (running) {
    try {
      // Pega um lote, envia e devolve quantas mensagens processou.
      const processed = await dispatchPendingMessages();

      // Fila vazia: espera um pouco para não ficar consultando o banco sem parar.
      if (processed === 0) {
        await sleep(config.workerPollIntervalMs);
      }
    } catch (error) {
      // Erro inesperado não derruba o worker. Ele registra e tenta de novo.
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

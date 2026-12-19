import { FastifyInstance } from 'fastify';
import { prisma } from '../src/infra/prisma/client';
import { resetProvider, setProvider } from '../src/infra/provider';
import { MessageProvider } from '../src/infra/provider/types';
import { dispatchPendingMessages } from '../src/modules/messages/dispatcher';
import { buildApp } from '../src/app';

export async function resetDatabase() {
  await prisma.webhookEvent.deleteMany();
  await prisma.message.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.campaign.deleteMany();
}

export async function createTestApp(): Promise<FastifyInstance> {
  return buildApp();
}

export async function drainQueue(maxLoops = 20) {
  for (let i = 0; i < maxLoops; i += 1) {
    const processed = await dispatchPendingMessages(50);
    const pending = await prisma.message.count({
      where: {
        OR: [
          { status: 'pending', nextAttemptAt: { lte: new Date() } },
          { status: 'pending', nextAttemptAt: null },
          { status: 'sending' },
        ],
      },
    });

    if (processed === 0 && pending === 0) {
      return;
    }

    if (processed === 0 && pending > 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

export function mockProvider(impl: MessageProvider['sendMessage']) {
  setProvider({ sendMessage: impl });
}

export function restoreProvider() {
  resetProvider();
}

export const sampleCampaign = {
  name: 'Pedido saiu',
  template: 'Olá {{nome}}, seu pedido {{pedido}} saiu para entrega.',
  contacts: [
    { phone: '+55 11 98888-1111', variables: { nome: 'Ana', pedido: '123' } },
    { phone: '5511988882222', variables: { nome: 'Bruno', pedido: '456' } },
  ],
};

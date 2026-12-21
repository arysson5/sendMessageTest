// Funções comuns dos testes de integração.
// Os testes não sobem o worker separado: drainQueue faz o papel dele.

import { FastifyInstance } from 'fastify';
import { prisma } from '../src/infra/prisma/client';
import { resetProvider, setProvider } from '../src/infra/provider';
import { MessageProvider } from '../src/infra/provider/types';
import { dispatchPendingMessages } from '../src/modules/messages/dispatcher';
import { buildApp } from '../src/app';

// Limpa o banco na ordem das FKs, para cada teste começar vazio.
export async function resetDatabase() {
  await prisma.webhookEvent.deleteMany();
  await prisma.message.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.campaign.deleteMany();
}

export async function createTestApp(): Promise<FastifyInstance> {
  return buildApp();
}

// Consome a fila até não restar pending/sending.
// Se só restar mensagem com nextAttemptAt no futuro, espera um pouco e tenta de novo.
export async function drainQueue(maxLoops = 20) {
  for (let i = 0; i < maxLoops; i += 1) {
    const processed = await dispatchPendingMessages(50);
    const pending = await prisma.message.count({
      where: {
        status: { in: ['pending', 'sending'] },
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

// Troca o provedor real por um mock, para forçar 400, 503 ou sucesso.
export function mockProvider(impl: MessageProvider['sendMessage']) {
  setProvider({ sendMessage: impl });
}

export function restoreProvider() {
  resetProvider();
}

// Massa mínima usada em vários testes: 2 contatos válidos e template com nome/pedido.
export const sampleCampaign = {
  name: 'Pedido saiu',
  template: 'Olá {{nome}}, seu pedido {{pedido}} saiu para entrega.',
  contacts: [
    { phone: '+55 11 98888-1111', variables: { nome: 'Ana', pedido: '123' } },
    { phone: '5511988882222', variables: { nome: 'Bruno', pedido: '456' } },
  ],
};

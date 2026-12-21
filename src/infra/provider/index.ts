// Ponte entre o worker e o fakeProvider.js.
// O arquivo do provedor permanece intacto; este wrapper só carrega e classifica o erro.
// Nos testes, setProvider() troca o provedor por um mock.

import path from 'node:path';
import { createRequire } from 'node:module';
import type { MessageProvider, ProviderFailure } from './types';

const loadModule = createRequire(__filename);

// fakeProvider.js é CommonJS e fica na raiz do projeto.
function loadFakeProvider(): MessageProvider {
  const modulePath = path.resolve(process.cwd(), 'fakeProvider.js');
  return loadModule(modulePath) as MessageProvider;
}

let currentProvider: MessageProvider = loadFakeProvider();

export function getProvider(): MessageProvider {
  return currentProvider;
}

export function setProvider(provider: MessageProvider): void {
  currentProvider = provider;
}

export function resetProvider(): void {
  currentProvider = loadFakeProvider();
}

// 400 = falha definitiva. 503 = falha temporária, vale retry.
export function getProviderErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as ProviderFailure).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

// O motivo da falha vai para messages.failure_reason e aparece no GET de acompanhamento.
export function getProviderErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'unexpected_provider_error';
}

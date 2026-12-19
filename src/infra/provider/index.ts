import path from 'node:path';
import { createRequire } from 'node:module';
import type { MessageProvider, ProviderFailure } from './types';

const loadModule = createRequire(__filename);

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

export function getProviderErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as ProviderFailure).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

export function getProviderErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'unexpected_provider_error';
}

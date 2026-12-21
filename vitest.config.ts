// Configuração dos testes automatizados.
// fileParallelism fica desligado porque os testes compartilham o mesmo PostgreSQL.

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});

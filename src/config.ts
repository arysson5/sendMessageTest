import dotenv from 'dotenv';

dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: intEnv('PORT', 3000),
  databaseUrl: required('DATABASE_URL'),
  workerConcurrency: intEnv('WORKER_CONCURRENCY', 5),
  workerPollIntervalMs: intEnv('WORKER_POLL_INTERVAL_MS', 500),
  workerLockTimeoutMs: intEnv('WORKER_LOCK_TIMEOUT_MS', 120000),
  maxSendAttempts: intEnv('MAX_SEND_ATTEMPTS', 5),
  retryBackoffBaseMs: intEnv('RETRY_BACKOFF_BASE_MS', 1000),
  logLevel: process.env.LOG_LEVEL ?? 'info',
};

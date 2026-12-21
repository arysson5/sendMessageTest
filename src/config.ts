// Lê o .env e centraliza todas as configurações da API e do worker.
// Se for alterar limite, retry ou porta, o ponto de partida é este arquivo.

import dotenv from 'dotenv';

dotenv.config();

// DATABASE_URL é obrigatória: sem banco a API e o worker não sobem.
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

// Lê número do ambiente. Se vier vazio ou inválido, usa o padrão do código.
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

  // Worker: quantas mensagens envia ao mesmo tempo e de quanto em quanto tempo olha a fila.
  workerConcurrency: intEnv('WORKER_CONCURRENCY', 5),
  workerPollIntervalMs: intEnv('WORKER_POLL_INTERVAL_MS', 500),
  // Se o processo cair no meio do envio, o lock antigo volta a ficar elegível depois deste tempo.
  workerLockTimeoutMs: intEnv('WORKER_LOCK_TIMEOUT_MS', 120000),
  maxSendAttempts: intEnv('MAX_SEND_ATTEMPTS', 5),
  retryBackoffBaseMs: intEnv('RETRY_BACKOFF_BASE_MS', 1000),
  logLevel: process.env.LOG_LEVEL ?? 'info',

  // Segurança básica: teto de body, rate limit e tamanho máximo dos campos.
  bodyLimitBytes: intEnv('BODY_LIMIT_BYTES', 1_048_576),
  rateLimitMax: intEnv('RATE_LIMIT_MAX', 100),
  rateLimitWindowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60_000),
  maxCampaignNameLength: intEnv('MAX_CAMPAIGN_NAME_LENGTH', 120),
  maxTemplateLength: intEnv('MAX_TEMPLATE_LENGTH', 4096),
  maxContactsPerCampaign: intEnv('MAX_CONTACTS_PER_CAMPAIGN', 10_000),
  maxVariableValueLength: intEnv('MAX_VARIABLE_VALUE_LENGTH', 512),
  maxWebhookIdLength: intEnv('MAX_WEBHOOK_ID_LENGTH', 128),
};

// O Compose sobe com NODE_ENV=production. Nesse modo o Swagger /docs não é registrado.
export function isProduction(): boolean {
  return config.nodeEnv === 'production';
}

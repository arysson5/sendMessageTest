// Roda antes dos testes. Deixa o ambiente previsível:
// sem falha aleatória do provedor, rate limit alto e backoff curto.

import dotenv from 'dotenv';

dotenv.config();

process.env.NODE_ENV = 'test';
process.env.FAKE_FAIL_RATE = '0';
process.env.LOG_LEVEL = 'error';
process.env.RETRY_BACKOFF_BASE_MS = process.env.RETRY_BACKOFF_BASE_MS ?? '10';
process.env.MAX_SEND_ATTEMPTS = process.env.MAX_SEND_ATTEMPTS ?? '5';
process.env.RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX ?? '10000';

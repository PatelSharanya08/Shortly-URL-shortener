import dotenv from 'dotenv';

dotenv.config();

function required(key: string): string {
  const value = process.env[key];
  if (value === undefined || !value.trim()) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function positiveInteger(key: string): number {
  const n = Number(required(key));
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${key} must be a positive integer`);
  return n;
}

export const env = {
  port: parseInt(required('PORT'), 10),
  nodeEnv: required('NODE_ENV'),
  baseUrl: required('BASE_URL'),
  corsOrigin: required('CORS_ORIGIN'),
  db: {
    host: required('DB_HOST'),
    port: parseInt(required('DB_PORT'), 10),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
  },
  redis: {
    host: required('REDIS_HOST'),
    port: parseInt(required('REDIS_PORT'), 10),
  },
  rateLimit: {
    shortenCapacity: positiveInteger('RATE_LIMIT_SHORTEN_CAPACITY'),
    shortenRefillPerSecond: positiveInteger('RATE_LIMIT_SHORTEN_REFILL'),
    redirectCapacity: positiveInteger('RATE_LIMIT_REDIRECT_CAPACITY'),
    redirectRefillPerSecond: positiveInteger('RATE_LIMIT_REDIRECT_REFILL'),
  },
  workerId: Number(required('WORKER_ID')),
  kafka: {
    brokers: required('KAFKA_BROKERS').split(','),
    clientId: required('KAFKA_CLIENT_ID'),
    clickTopic: required('KAFKA_CLICK_TOPIC'),
  },
  // New: auth module config, same fail-fast required() convention as everything else here
  // -- no silent default for JWT_EXPIRES_IN, matching how every other value in this file
  // is treated. If it's missing from .env, boot fails loudly instead of running with an
  // accidental, undocumented default.
  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: required('JWT_EXPIRES_IN'),
  },
};
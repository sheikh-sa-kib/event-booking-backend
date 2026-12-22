import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config(); // fallback to current working directory .env

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  PORT: z.coerce.number().int().positive().default(4000),
  
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRY_HOURS: z.coerce.number().int().positive().default(168),
  
  LOCK_STRATEGY: z.enum(['naive', 'pessimistic', 'optimistic', 'constraint']).default('constraint'),
  
  HOLD_TTL_MINUTES: z.coerce.number().int().positive().default(10),
  MAX_SEATS_PER_HOLD: z.coerce.number().int().positive().default(10),
  REAPER_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  
  PAYMENT_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0),
  PAYMENT_LATENCY_MS: z.coerce.number().int().nonnegative().default(500),
  // Shared secret the mock provider signs webhooks with. Webhook route answers 503 when unset.
  PAYMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
  // When set, the mock provider also delivers a signed payment.succeeded webhook here after a charge.
  PAYMENT_WEBHOOK_URL: z.string().url().optional(),
  
  NAIVE_RACE_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
  // Not z.coerce.boolean(): Boolean("false") is true, so the lab could never be disabled.
  LAB_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  
  // Secure cookies need HTTPS. Only set to 'false' for the plain-HTTP public-IP fallback.
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),

  RUN_REAPER: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(1),

  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
  API_ORIGIN: z.string().url().default('http://localhost:4000'),
  
  CURRENCY: z.string().length(3).default('BDT'),
  LOCALE: z.string().default('en-GB'),
});

type Config = z.infer<typeof envSchema>;

let config: Config | null = null;

export function getConfig(): Config {
  if (!config) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error('❌ Invalid environment variables:', result.error.flatten());
      process.exit(1);
    }
    config = result.data;
  }
  return config;
}

export const cfg = getConfig();

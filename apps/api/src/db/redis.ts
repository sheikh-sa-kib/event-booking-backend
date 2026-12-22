import Redis from 'ioredis';
import { cfg } from '../config.js';

let redis: Redis | null = null;

export function getRedis(): Redis {
  if (!redis) {
    redis = new Redis(cfg.REDIS_URL, {
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    });

    redis.on('error', (err) => {
      console.error('❌ Redis error:', err);
    });
  }
  return redis;
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
  }
}

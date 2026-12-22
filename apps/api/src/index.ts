import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { cfg } from './config.js';
import { getPool, closePool } from './db/pool.js';
import { getRedis, closeRedis } from './db/redis.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler } from './middleware/errors.js';
import { ipRateLimiter } from './middleware/rateLimit.js';
import { idempotencyMiddleware } from './middleware/idempotency.js';
import { optionalAuth, requireAuth } from './middleware/auth.js';
import { authRouter } from './routes/auth.routes.js';
import { eventsRouter } from './routes/events.routes.js';
import { holdsRouter } from './routes/holds.routes.js';
import bookingsRouter from './routes/bookings.routes.js';
import { labRouter } from './routes/lab.routes.js';
import { paymentsRouter } from './routes/payments.routes.js';
import { metrics } from './services/metrics.service.js';
import { startReaper } from './workers/reaper.js';

const app: Express = express();
const port = cfg.PORT;
app.set('trust proxy', cfg.TRUST_PROXY_HOPS); // proxies in front of the API, for the real client IP

app.use(requestIdMiddleware);
app.use(
  cors({
    origin: cfg.WEB_ORIGIN,
    credentials: true,
  })
);
app.use(helmet());
app.use(cookieParser());
// Keep the raw bytes: webhook signatures are computed over the body exactly as sent
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);
app.use(
  pinoHttp({
    level: cfg.LOG_LEVEL,
    redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password'],
  })
);

// Health check — real ping to db and redis
app.get(['/healthz', '/api/healthz'], async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const redis = getRedis();

    const [dbResult, redisResult] = await Promise.all([
      pool.query('SELECT 1 as up'),
      redis.ping(),
    ]);

    const dbStatus = dbResult.rows[0]?.up === 1 ? 'up' : 'down';
    const redisStatus = redisResult === 'PONG' ? 'up' : 'down';

    const statusCode = dbStatus === 'up' && redisStatus === 'up' ? 200 : 503;
    res.status(statusCode).json({ db: dbStatus, redis: redisStatus });
  } catch (error) {
    req.log?.error({ err: error }, 'healthcheck failed');
    res.status(503).json({ db: 'down', redis: 'down' });
  }
});

// Signed provider webhooks: no session, no idempotency key, no IP rate limit
app.use('/api/payments', paymentsRouter);

// Populate user context if session cookie is present
app.use('/api', optionalAuth);

// Mutating routes under /api apply ip rate limiting & idempotency
app.use('/api', ipRateLimiter);
app.use('/api', idempotencyMiddleware());

// Mount routers
app.use('/api/auth', authRouter);
app.use('/api/events', eventsRouter);
app.use('/api/holds', holdsRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/lab', labRouter);
app.get('/api/me', requireAuth, (req: Request, res: Response) => {
  res.status(200).json({ user: req.user });
});

// Metrics endpoint per TechSpec §7 & §13. Not public: in production the API is reachable directly.
app.get('/metrics', (_req: Request, res: Response, next) => {
  if (cfg.NODE_ENV === 'production') return next();
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.status(200).send(metrics.toPrometheus());
});

// Central error handler
app.use(errorHandler);

// Graceful shutdown
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

let server: ReturnType<typeof app.listen> | undefined;

async function shutdown(): Promise<void> {
  console.log('Shutting down gracefully...');
  // Stop accepting connections and let in-flight requests finish before closing the pools
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  await Promise.all([closePool(), closeRedis()]);
  process.exit(0);
}

// Start server if not imported
if (process.env.NODE_ENV !== 'test') {
  server = app.listen(port, () => {
    console.log(`✅ API server running on http://localhost:${port}`);
    console.log(`🔐 Lock strategy: ${cfg.LOCK_STRATEGY}`);
    // Hosts without a separate worker process run the reaper here
    if (cfg.RUN_REAPER) void startReaper('reaper-api');
  });
}

export default app;

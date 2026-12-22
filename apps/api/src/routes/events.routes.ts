import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { AppError, ErrorCode } from 'seatlock-shared';
import { eventRepo } from '../repositories/event.repo.js';
import { seatRepo } from '../repositories/seat.repo.js';
import { requireAuth } from '../middleware/auth.js';
import { waitlistService } from '../services/waitlist.service.js';
import { getPool } from '../db/pool.js';

const router = Router();

// Cursor is "<startsAt ISO>,<event id>" — keyset on (starts_at, id) so ties are not skipped
const listQuerySchema = z.object({
  cursor: z
    .string()
    .transform((c) => c.split(','))
    .pipe(z.tuple([z.string().datetime(), z.string().uuid()]))
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// GET /api/events
router.get('/', async (req: Request, res: Response) => {
  const { cursor, limit } = listQuerySchema.parse(req.query);

  const result = await eventRepo.listEvents({ cursor, limit });

  res.setHeader('Cache-Control', 'public, max-age=10, s-maxage=30, stale-while-revalidate=60');
  res.status(200).json(result);
});

// GET /api/events/:id
router.get('/:id', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  const event = await eventRepo.findBySlugOrId(id);
  if (!event) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.status(200).json({ event });
});

// GET /api/events/:id/seats
router.get('/:id/seats', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  const event = await eventRepo.findBySlugOrId(id);
  if (!event) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  const viewerId = req.user?.id ?? null;
  const seats = await seatRepo.mapForEvent(event.id, viewerId);
  const serverTime = new Date().toISOString();

  // Seat map is highly dynamic and viewer-specific (held_by_me) -> must never be cached
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  res.status(200).json({ seats, serverTime });
});

// GET /api/events/:id/stats
router.get('/:id/stats', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  const event = await eventRepo.findBySlugOrId(id);
  if (!event) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
  }

  const stats = await eventRepo.getStats(event.id);
  if (!stats) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Event stats not found', 404);
  }

  res.setHeader('Cache-Control', 'public, max-age=5, s-maxage=10');
  res.status(200).json(stats);
});

const uuidParam = z.string().uuid();

// Waiting list for sold-out events
router.get('/:id/waitlist', requireAuth, async (req: Request, res: Response) => {
  res.json(await waitlistService.status(req.user!.id, uuidParam.parse(req.params.id)));
});
router.post('/:id/waitlist', requireAuth, async (req: Request, res: Response) => {
  res.status(201).json(await waitlistService.join(req.user!.id, uuidParam.parse(req.params.id)));
});
router.delete('/:id/waitlist', requireAuth, async (req: Request, res: Response) => {
  await waitlistService.leave(req.user!.id, uuidParam.parse(req.params.id));
  res.status(204).end();
});

// PATCH /api/events/:id/status — organizer pauses or resumes sales
const statusSchema = z.object({ status: z.enum(['on_sale', 'paused']) });
router.patch('/:id/status', requireAuth, async (req: Request, res: Response) => {
  if (req.user!.role !== 'organizer' && req.user!.role !== 'admin') {
    throw new AppError(ErrorCode.FORBIDDEN, 'Only organizers can change event status', 403);
  }
  const { status } = statusSchema.parse(req.body);
  const { rows } = await getPool().query(
    `UPDATE events SET status = $1 WHERE id = $2::uuid AND status IN ('on_sale','paused') RETURNING id, status`,
    [status, uuidParam.parse(req.params.id)]
  );
  if (!rows[0]) throw new AppError(ErrorCode.NOT_FOUND, 'Event not found or not in a pausable state', 404);
  res.json(rows[0]);
});

export const eventsRouter = router;

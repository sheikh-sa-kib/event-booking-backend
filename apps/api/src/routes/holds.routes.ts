import { Router, type Request, type Response } from 'express';
import { HoldCreateSchema, AppError, ErrorCode } from 'seatlock-shared';
import { requireAuth } from '../middleware/auth.js';
import { holdService } from '../services/hold.service.js';
import { getRequestId } from '../middleware/requestId.js';

const router = Router();

// POST /api/holds — create multi-seat hold (requires auth + idempotency key)
router.post('/', requireAuth, async (req: Request, res: Response) => {
  const input = HoldCreateSchema.parse(req.body);
  const userId = req.user!.id;
  const requestId = getRequestId();

  const result = await holdService.createHold(userId, input, requestId);
  res.status(201).json(result);
});

// DELETE /api/holds/:groupId — release held seats
router.delete('/:groupId', requireAuth, async (req: Request, res: Response) => {
  const holdGroupId = req.params.groupId;
  if (!holdGroupId) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Hold group ID required', 404);
  }

  const userId = req.user!.id;
  const requestId = getRequestId();

  await holdService.releaseHold(userId, holdGroupId, requestId);
  res.status(204).send();
});

// GET /api/holds/mine — retrieve active holds for current user
router.get('/mine', requireAuth, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const holds = await holdService.getMyHolds(userId);
  // serverTime anchors the checkout countdown to the server clock (AppFlow §3)
  res.status(200).json({ holds, serverTime: new Date().toISOString() });
});

export const holdsRouter = router;

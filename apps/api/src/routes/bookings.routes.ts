import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getRequestId } from '../middleware/requestId.js';
import { bookingService } from '../services/booking.service.js';
import { AppError, ErrorCode } from 'seatlock-shared';

const router = Router();

const createBookingSchema = z.object({
  holdGroupId: z.string().uuid('Invalid holdGroupId format'),
});

/**
 * POST /api/bookings
 * Purchases a held group of seats via 3-phase flow.
 * Requires sl_session auth cookie and Idempotency-Key header.
 */
router.post(
  '/',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_FAILED,
          parsed.error.errors[0]?.message ?? 'Invalid request body',
          400,
          { errors: parsed.error.format() }
        );
      }

      const idempotencyKey = (req.headers['idempotency-key'] as string) || '';
      const requestId = getRequestId();
      const user = req.user!;

      const booking = await bookingService.createBooking({
        userId: user.id,
        holdGroupId: parsed.data.holdGroupId,
        idempotencyKey,
        ...(requestId ? { requestId } : {}),
      });

      res.status(201).json({ booking });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/bookings/mine
 * Retrieves all bookings belonging to the currently logged in buyer.
 */
router.get(
  '/mine',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const bookings = await bookingService.getMyBookings(user.id);
      res.json({ bookings });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/bookings/:reference/cancel
 * Cancels a confirmed booking before the event starts; seats return to inventory and the
 * waiting list is notified. Repeating it returns the already-cancelled booking.
 */
router.post(
  '/:reference/cancel',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const booking = await bookingService.cancelBooking(req.params.reference ?? '', req.user!, getRequestId());
    res.json({ booking });
  }
);

/**
 * GET /api/bookings/:reference
 * Retrieves a single booking by reference (e.g. BK-7Q2F-4M1X).
 */
router.get(
  '/:reference',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const reference = req.params.reference ?? '';
      const booking = await bookingService.getBookingByReference(reference, user);
      res.json({ booking });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

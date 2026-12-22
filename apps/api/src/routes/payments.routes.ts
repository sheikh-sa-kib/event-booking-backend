import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { AppError, ErrorCode } from 'seatlock-shared';
import { cfg } from '../config.js';
import { paymentService } from '../services/payment.service.js';
import { bookingService } from '../services/booking.service.js';

const router = Router();

const eventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(100),
  data: z.object({
    bookingId: z.string().uuid().optional(),
    paymentRef: z.string().max(100).optional(),
    reason: z.string().max(200).optional(),
  }),
});

// POST /api/payments/webhook — mounted before auth/idempotency: the signature is the authentication
router.post('/webhook', async (req: Request, res: Response) => {
  const secret = cfg.PAYMENT_WEBHOOK_SECRET;
  if (!secret) {
    res.status(503).json({ error: { code: ErrorCode.INTERNAL, message: 'Webhooks are not configured' } });
    return;
  }
  const raw = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ?? '';
  if (!paymentService.verify(raw, req.header('x-payment-signature'), secret)) {
    throw new AppError(ErrorCode.WEBHOOK_SIGNATURE_INVALID, 'Invalid or expired webhook signature', 400);
  }
  const result = await bookingService.processPaymentEvent(eventSchema.parse(req.body));
  res.status(200).json(result);
});

export const paymentsRouter = router;

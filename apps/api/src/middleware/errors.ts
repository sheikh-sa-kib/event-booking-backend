import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCode, ApiErrorResponse } from 'seatlock-shared';
import { getRequestId } from './requestId.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = getRequestId();

  // 1. Known AppError
  if (err instanceof AppError) {
    const status = err.httpStatus;
    const body: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      },
    };
    res.status(status).json(body);
    return;
  }

  // 2. Zod validation error
  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      error: {
        code: ErrorCode.VALIDATION_FAILED,
        message: 'Input validation failed',
        details: { issues: err.flatten().fieldErrors },
        requestId,
      },
    };
    res.status(400).json(body);
    return;
  }

  // 3. Postgres error codes
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const pgErr = err as { code: string; message: string; detail?: string };

    // 23505 = unique_violation, 23P01 = exclusion_violation (booking_seats_one_live_per_seat)
    if (pgErr.code === '23505' || pgErr.code === '23P01') {
      const body: ApiErrorResponse = {
        error: {
          code: ErrorCode.SEAT_UNAVAILABLE,
          message: 'Seat was taken a moment ago. Pick another.',
          details: { detail: pgErr.detail },
          requestId,
        },
      };
      res.status(409).json(body);
      return;
    }

    // 40P01 = deadlock_detected
    if (pgErr.code === '40P01') {
      console.error(`🚨 [DEFECT: DEADLOCK DETECTED] Request: ${requestId}`, pgErr);
      const body: ApiErrorResponse = {
        error: {
          code: ErrorCode.SEAT_UNAVAILABLE,
          message: 'Lock contention conflict occurred. Please retry your selection.',
          requestId,
        },
      };
      res.status(409).json(body);
      return;
    }

    // 40001 = serialization_failure
    if (pgErr.code === '40001') {
      const body: ApiErrorResponse = {
        error: {
          code: ErrorCode.SEAT_UNAVAILABLE,
          message: 'Transaction serialization conflict. Please retry.',
          requestId,
        },
      };
      res.status(409).json(body);
      return;
    }
  }

  // 4. Fallback unhandled error
  console.error(`💥 Unhandled internal error [${requestId}]:`, err);

  const body: ApiErrorResponse = {
    error: {
      code: ErrorCode.INTERNAL,
      message: 'An unexpected error occurred. Please try again.',
      requestId,
    },
  };
  res.status(500).json(body);
}

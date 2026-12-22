export enum ErrorCode {
  VALIDATION_FAILED = 'VALIDATION_FAILED',
  IDEMPOTENCY_KEY_REQUIRED = 'IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_KEY_INVALID = 'IDEMPOTENCY_KEY_INVALID',
  UNAUTHENTICATED = 'UNAUTHENTICATED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  SEAT_UNAVAILABLE = 'SEAT_UNAVAILABLE',
  HOLD_EXPIRED = 'HOLD_EXPIRED',
  REQUEST_IN_PROGRESS = 'REQUEST_IN_PROGRESS',
  IDEMPOTENCY_KEY_REUSED = 'IDEMPOTENCY_KEY_REUSED',
  HOLD_LIMIT_EXCEEDED = 'HOLD_LIMIT_EXCEEDED',
  PAYMENT_DECLINED = 'PAYMENT_DECLINED',
  RATE_LIMITED = 'RATE_LIMITED',
  BOOKING_NOT_CANCELLABLE = 'BOOKING_NOT_CANCELLABLE',
  SEATS_STILL_AVAILABLE = 'SEATS_STILL_AVAILABLE',
  WEBHOOK_SIGNATURE_INVALID = 'WEBHOOK_SIGNATURE_INVALID',
  INTERNAL = 'INTERNAL',
}

export const HTTP_STATUS_BY_ERROR_CODE: Record<ErrorCode, number> = {
  [ErrorCode.VALIDATION_FAILED]: 400,
  [ErrorCode.IDEMPOTENCY_KEY_REQUIRED]: 400,
  [ErrorCode.IDEMPOTENCY_KEY_INVALID]: 400,
  [ErrorCode.UNAUTHENTICATED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.SEAT_UNAVAILABLE]: 409,
  [ErrorCode.HOLD_EXPIRED]: 409,
  [ErrorCode.REQUEST_IN_PROGRESS]: 409,
  [ErrorCode.IDEMPOTENCY_KEY_REUSED]: 422,
  [ErrorCode.HOLD_LIMIT_EXCEEDED]: 422,
  [ErrorCode.PAYMENT_DECLINED]: 402,
  [ErrorCode.RATE_LIMITED]: 429,
  [ErrorCode.BOOKING_NOT_CANCELLABLE]: 409,
  [ErrorCode.SEATS_STILL_AVAILABLE]: 409,
  [ErrorCode.WEBHOOK_SIGNATURE_INVALID]: 400,
  [ErrorCode.INTERNAL]: 500,
};

export interface ApiErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown> | undefined;
    requestId?: string | undefined;
  };
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    httpStatus?: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus ?? HTTP_STATUS_BY_ERROR_CODE[code] ?? 500;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response, NextFunction } from 'express';
import { nanoid } from 'nanoid';

export interface RequestStore {
  requestId: string;
  userId?: string;
  route?: string;
  startTime: number;
}

export const requestStorage = new AsyncLocalStorage<RequestStore>();

export function getRequestId(): string {
  return requestStorage.getStore()?.requestId ?? 'unknown';
}

export function getCurrentUserId(): string | undefined {
  return requestStorage.getStore()?.userId;
}

export function setCurrentUserId(userId: string): void {
  const store = requestStorage.getStore();
  if (store) {
    store.userId = userId;
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('X-Request-Id');
  const requestId = incomingId && incomingId.length <= 64 ? incomingId : `req_${nanoid(16)}`;

  res.setHeader('X-Request-Id', requestId);

  const store: RequestStore = {
    requestId,
    startTime: Date.now(),
    route: req.path,
  };

  requestStorage.run(store, () => {
    next();
  });
}

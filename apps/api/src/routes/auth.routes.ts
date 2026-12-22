import { Router, type Request, type Response } from 'express';
import { RegisterSchema, LoginSchema, AppError, ErrorCode } from 'seatlock-shared';
import { userRepo } from '../repositories/user.repo.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  setSessionCookie,
  clearSessionCookie,
} from '../services/auth.service.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// POST /api/auth/register
router.post('/register', async (req: Request, res: Response) => {
  const input = RegisterSchema.parse(req.body);

  const existing = await userRepo.findByEmail(input.email);
  if (existing) {
    throw new AppError(ErrorCode.VALIDATION_FAILED, 'Email is already registered', 400);
  }

  const passwordHash = await hashPassword(input.password);
  const user = await userRepo
    .create({
      email: input.email,
      name: input.name,
      passwordHash,
      role: 'buyer',
    })
    .catch((err: { code?: string }) => {
      // A concurrent sign-up can win the race past the check above; the unique index decides.
      if (err.code === '23505') {
        throw new AppError(ErrorCode.VALIDATION_FAILED, 'Email is already registered', 400);
      }
      throw err;
    });

  const token = signToken(user);
  setSessionCookie(res, token);

  res.status(201).json({ user });
});

// POST /api/auth/login
router.post('/login', async (req: Request, res: Response) => {
  const input = LoginSchema.parse(req.body);

  const userWithHash = await userRepo.findByEmail(input.email);
  if (!userWithHash) {
    throw new AppError(ErrorCode.VALIDATION_FAILED, 'Invalid email or password', 400);
  }

  const valid = await verifyPassword(userWithHash.password_hash, input.password);
  if (!valid) {
    throw new AppError(ErrorCode.VALIDATION_FAILED, 'Invalid email or password', 400);
  }

  const user = {
    id: userWithHash.id,
    email: userWithHash.email,
    name: userWithHash.name,
    role: userWithHash.role,
    createdAt: userWithHash.createdAt,
    updatedAt: userWithHash.updatedAt,
  };

  const token = signToken(user);
  setSessionCookie(res, token);

  res.status(200).json({ user });
});

// POST /api/auth/logout
router.post('/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.status(204).send();
});

// GET /api/me
router.get('/me', requireAuth, (req: Request, res: Response) => {
  res.status(200).json({ user: req.user });
});

export const authRouter = router;

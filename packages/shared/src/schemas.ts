import { z } from 'zod';

export const RegisterSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name must be at most 120 characters'),
  password: z.string().min(10, 'Password must be at least 10 characters'),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const HoldCreateSchema = z.object({
  eventId: z.string().uuid('Invalid eventId UUID'),
  seatIds: z
    .array(z.string().uuid('Invalid seatId UUID'))
    .min(1, 'At least one seat must be selected')
    .max(6, 'You may hold at most 6 seats')
    .refine((items) => new Set(items).size === items.length, {
      message: 'Duplicate seat IDs in selection',
    }),
});

export const BookingCreateSchema = z.object({
  holdGroupId: z.string().uuid('Invalid holdGroupId UUID'),
});

export const EventsQuerySchema = z.object({
  cursorStartsAt: z.string().datetime().optional(),
  cursorId: z.string().uuid().optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  includePast: z.coerce.boolean().default(false),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type HoldCreateInput = z.infer<typeof HoldCreateSchema>;
export type BookingCreateInput = z.infer<typeof BookingCreateSchema>;
export type EventsQueryInput = z.infer<typeof EventsQuerySchema>;

export type UserRole = 'buyer' | 'organizer' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface Venue {
  id: string;
  name: string;
  city: string;
  timezone: string;
  createdAt: string;
}

export type EventStatus = 'draft' | 'on_sale' | 'paused' | 'cancelled' | 'completed';

export interface Event {
  id: string;
  venueId: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  doorsAt: string | null;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
}

export interface EventListItem {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  venue: string;
  city: string;
  total: number;
  available: number;
  minPriceCents: number;
  maxPriceCents: number;
}

export type SeatStatus = 'available' | 'held' | 'held_by_me' | 'booked';

export interface SeatItem {
  id: string;
  label: string;
  rowLabel: string;
  seatNumber: number;
  section: string;
  priceCents: number;
  status: SeatStatus;
}

export type HoldStatus = 'active' | 'converting' | 'converted' | 'released' | 'expired';

export interface Hold {
  id: string;
  holdGroupId: string;
  seatId: string;
  eventId: string;
  userId: string;
  status: HoldStatus;
  expiresAt: string;
  createdAt: string;
  releasedAt: string | null;
}

export type BookingStatus = 'pending' | 'confirmed' | 'failed' | 'cancelled' | 'abandoned';

export interface Booking {
  id: string;
  reference: string;
  userId: string;
  eventId: string;
  holdGroupId: string | null;
  status: BookingStatus;
  totalCents: number;
  currency: string;
  paymentRef: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
}

export interface BookingSeat {
  bookingId: string;
  seatId: string;
  priceCents: number;
  bookingStatus: string;
}

export interface BookingWithSeats extends Booking {
  eventTitle: string;
  eventStartsAt: string;
  venueName: string;
  venueCity: string;
  seats: Array<{
    id: string;
    label: string;
    priceCents: number;
  }>;
}

export type LedgerKind =
  | 'hold_created'
  | 'hold_released'
  | 'hold_expired'
  | 'hold_converted'
  | 'booking_pending'
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'payment_failed'
  | 'payment_succeeded'
  | 'seat_oversold_detected';

export type LockStrategyName = 'naive' | 'pessimistic' | 'optimistic' | 'constraint';

export interface EventStats {
  total: number;
  available: number;
  held: number;
  booked: number;
  revenueCents: number;
}

export interface HoldCreateResponse {
  holdGroupId: string;
  eventId: string;
  seats: Array<{
    id: string;
    label: string;
    priceCents: number;
  }>;
  expiresAt: string;
  serverTime: string;
}

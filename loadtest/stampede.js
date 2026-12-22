import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const concurrency = parseInt(__ENV.CONCURRENCY || '50', 10);
const baseUrl = __ENV.API_URL || 'http://localhost:4000';
const labEventId = '0191eb70-9999-7000-8000-000000000001';
const labSeatId = '0191eb70-9999-7000-8000-000000000002';

export const options = {
  scenarios: {
    stampede: {
      executor: 'per-vu-iterations',
      vus: concurrency,
      iterations: 1,
      maxDuration: '30s',
    },
  },
};

const grantedCounter = new Counter('holds_granted');
const conflictCounter = new Counter('holds_conflict');
const errorCounter = new Counter('holds_error');
const holdDuration = new Trend('hold_request_duration', true);

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// POST /api/holds requires a session: log in once as the seeded demo user and share the token.
// Which user holds does not matter here — the invariant under test is one live hold per seat.
export function setup() {
  const res = http.post(
    `${baseUrl}/api/auth/login`,
    JSON.stringify({ email: 'demo@seatlock.test', password: 'demo-password-123' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const cookie = res.cookies.sl_session && res.cookies.sl_session[0];
  if (!cookie) throw new Error(`login failed with status ${res.status} — run npm run seed first`);
  return { token: cookie.value };
}

export default function (data) {
  const idempotencyKey = uuidv4();

  const payload = JSON.stringify({
    eventId: labEventId,
    seatIds: [labSeatId],
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      Authorization: `Bearer ${data.token}`,
    },
  };

  const t0 = new Date().getTime();
  const res = http.post(`${baseUrl}/api/holds`, payload, params);
  const duration = new Date().getTime() - t0;
  holdDuration.add(duration);

  if (res.status === 201) {
    grantedCounter.add(1);
  } else if (res.status === 409) {
    conflictCounter.add(1);
  } else {
    errorCounter.add(1);
  }

  check(res, {
    'status is 201 or 409': (r) => r.status === 201 || r.status === 409,
  });
}

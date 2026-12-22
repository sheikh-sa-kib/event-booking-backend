> Backend repository. The matching frontend is in `event-booking-frontend`.

# SeatLock

Event booking system teaching database **concurrency**, **transactions**, **row-level locking**, and **idempotency**.

## Getting Started

```bash
cp .env.example .env
npm run up         # Docker Compose: Postgres, Redis, healthchecks
npm run dev        # Start API (4000) and Web (3000)
```

## Verify

- **Web**: http://localhost:3000
- **API**: http://localhost:4000/healthz
- **Postgres**: psql postgresql://seatlock:seatlock@localhost:5433/seatlock

## Scripts

```bash
npm run reset             # Clean Docker volumes, rebuild
npm run typecheck         # TypeScript strict mode
npm run lint              # ESLint
npm run test              # Jest + Supertest (real Postgres)
npm run test:concurrency  # Concurrency tests (50/200/500 parallel holds)
npm run loadtest          # k6 stampede test (500 concurrent requests on 1 seat)
npm run seed              # Idempotent demo data
npm run verify:integrity  # 6 SQL assertions on data consistency
```

## Benchmarks

Hardware: AMD Ryzen 3 3250U with Radeon Graphics (4 vCPU cores), RAM: 5.2Gi, Linux x86_64
Postgres: 18-alpine in Docker, default config, shared_buffers 128MB

| Strategy | Conc. | Granted | Conflicts | 5xx | **Oversell** | p50 | p95 | p99 | Retries | Deadlocks |
|---|---|---|---|---|---|---|---|---|---|---|
| **naive** | 50 | 7 | 43 | 0 | **6** | 444ms | 482ms | 483ms | — | 0 |
| **naive** | 200 | 30 | 170 | 0 | **29** | 578ms | 741ms | 745ms | — | 0 |
| **naive** | 500 | 30 | 470 | 0 | **29** | 701ms | 1028ms | 1040ms | — | 0 |
| **pessimistic** | 50 | 1 | 49 | 0 | **0** | 1503ms | 2244ms | 2299ms | — | 0 |
| **pessimistic** | 200 | 1 | 199 | 0 | **0** | 905ms | 1103ms | 1120ms | — | 0 |
| **pessimistic** | 500 | 1 | 499 | 0 | **0** | 875ms | 1370ms | 1409ms | — | 0 |
| **optimistic** | 50 | 1 | 49 | 0 | **0** | 132ms | 198ms | 207ms | 24 | 0 |
| **optimistic** | 200 | 1 | 199 | 0 | **0** | 340ms | 432ms | 439ms | 29 | 0 |
| **optimistic** | 500 | 1 | 499 | 0 | **0** | 718ms | 1098ms | 1109ms | 24 | 0 |
| **constraint** | 50 | 1 | 49 | 0 | **0** | 109ms | 146ms | 146ms | — | 0 |
| **constraint** | 200 | 1 | 199 | 0 | **0** | 270ms | 402ms | 408ms | — | 0 |
| **constraint** | 500 | 1 | 499 | 0 | **0** | 1653ms | 3896ms | 3912ms | — | 0 |

---

## Architecture

```mermaid
flowchart TD
    Client["Browser / Contender Client"] -->|HTTP / Idempotency-Key| MW["Express Middleware (RateLimit, Idempotency, RequestID)"]
    MW --> Route["Route Controller"]
    Route --> Service["Hold / Booking Service"]
    
    subgraph Lock_Strategies ["Plug-and-Play Lock Strategies"]
        Constraint["constraint: Partial Unique Index (SQL: 23505)"]
        Pessimistic["pessimistic: SELECT ... FOR UPDATE (ORDER BY id)"]
        Optimistic["optimistic: Version Column + Outside-Txn Jittered Retry"]
        Naive["naive: Application-level check (Demonstrates Bug)"]
    end
    
    Service --> Lock_Strategies
    Lock_Strategies --> PG[("PostgreSQL 18 Database Engine")]
    
    subgraph Background_Workers ["Distributed Async Reapers"]
        R1["Reaper Worker Replica 1"] -->|FOR UPDATE SKIP LOCKED| PG
        R2["Reaper Worker Replica 2"] -->|FOR UPDATE SKIP LOCKED| PG
    end
```

### Three Layers:
- **Repository** (`seatRepo`, `eventRepo`, `bookingRepo`) — explicit column lists, FK indexes, single source of truth (`seatRepo.mapForEvent`).
- **Service** (`holdService`, `bookingService`) — transaction boundaries (`withTransaction`), strategy dispatch, outside-transaction payment processing.
- **Routes** (Express controllers) — HTTP → service → structured error mapping & response.

### Four Locking Strategies (switchable via `LOCK_STRATEGY` env or `/api/lab/stampede`):
1. **Naive** — No locks; deliberately demonstrates race conditions and oversell.
2. **Pessimistic** — `SELECT ... FOR UPDATE` with strict alphabetical seat sorting to prevent ABBA deadlocks + `lock_timeout = 3s`.
3. **Optimistic** — Version column check with jittered retry *outside* database transactions to prevent connection pool exhaustion.
4. **Constraint** — Partial unique index (`holds_one_live_per_seat`) + lazy expiry in the same transaction for sub-150ms throughput.

### State Machines:
- **Holds**: `active` → `converting` → `expired` / `released`
- **Bookings**: `pending` → `confirmed` / `failed` / `abandoned`

## Testing & Verification Suite

- **Unit Tests**: Pure domain logic, booking reference generation (100,000 no-collision assertion), Mulberry32 PRNG mock payments.
- **Integration Tests**: 3-phase booking flow, crash recovery (`CRASH_AFTER_RESERVE`), expired hold handling, payment decline preservation.
- **Concurrency Stampedes**: 50 parallel contenders on 1 seat across all 4 strategies (verifying 1 winner, 49 conflicts, 0 errors, 0 deadlocks).
- **SKIP LOCKED Concurrency**: 2 concurrent reaper replicas sweeping 400 expired holds with 0 overlaps and 0 blocking.
- **Database Integrity Verifier**: 6 rigorous SQL assertions verifying zero double-sold seats, zero multi-holds, matching sums, and valid payment references.

## Key Engineering Insights

1. **The database is the lock manager**: Application-level checks always fail under concurrency. Database indexes and row locks guarantee atomicity.
2. **Never sleep inside a transaction**: Optimistic retries must release client connections back to the pool before jittered sleep.
3. **Multi-seat sorting eliminates deadlocks**: Locking seats in strict order `[s1, s2]` completely eliminates ABBA deadlocks.
4. **Reaper with `FOR UPDATE SKIP LOCKED`**: Scales linearly across N replicas without distributed locks or coordination overhead.
5. **Strict idempotency**: Every mutating API request requires an `Idempotency-Key` UUIDv4, verified and recorded in Postgres.

## License

MIT

#!/usr/bin/env bash
# Stampede orchestration (ImplementationPlan T7.2): reset the lab seat -> k6 -> verify-oversell.sql.
# Needs the API running on the host (npm run dev:api) with the lab enabled (NODE_ENV != production),
# and seed data (npm run seed) for the demo login. Note the per-IP limiter (100 req/min) answers
# the excess of a large stampede with 429s, which k6 counts as errors; oversell is unaffected.
set -euo pipefail
cd "$(dirname "$0")"

API_URL="${API_URL:-http://localhost:4000}"
CONCURRENCY="${CONCURRENCY:-500}"
DATABASE_URL="${DATABASE_URL:-postgresql://seatlock:seatlock@localhost:5433/seatlock}"

curl -fsS -X POST "$API_URL/api/lab/reset" >/dev/null

if command -v k6 >/dev/null; then
  k6 run -e API_URL="$API_URL" -e CONCURRENCY="$CONCURRENCY" stampede.js
else
  # k6 from the compose "loadtest" profile reaches the host API via the Docker host gateway
  docker compose --profile loadtest run --rm \
    -e API_URL="${API_URL/localhost/host.docker.internal}" -e CONCURRENCY="$CONCURRENCY" \
    k6 run /loadtest/stampede.js
fi

echo "OVERSELL: $(psql "$DATABASE_URL" -tA -f verify-oversell.sql)"

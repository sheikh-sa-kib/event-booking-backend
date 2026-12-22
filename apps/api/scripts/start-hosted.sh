#!/bin/sh
# Start command for a single hosted service: migrate, seed an empty database, then serve.
set -e
npx node-pg-migrate --tsx -m src/db/migrations up
node --import tsx src/db/seed.ts --if-empty
exec node --import tsx src/index.ts

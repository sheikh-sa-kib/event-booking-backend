#!/bin/sh
# Start command for a single hosted service: migrate, seed an empty database, then serve.
set -e
# pg already treats sslmode=require as verify-full and warns about it; say what we mean
DATABASE_URL=$(printf '%s' "$DATABASE_URL" | sed 's/sslmode=require/sslmode=verify-full/')
export DATABASE_URL
npx node-pg-migrate --tsx -m src/db/migrations up
node --import tsx src/db/seed.ts --if-empty
exec node --import tsx src/index.ts

# Production image for the SeatLock API, its migrations and the reaper worker (same image,
# different command). Build context: the 01-event-booking folder.
FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# shortcut: devDependencies stay in the image because the API runs TypeScript through tsx
# (the shared package ships .ts source). Bundle with esbuild if image size starts to matter.
RUN npm ci -w apps/api -w packages/shared --no-audit --no-fund && npm cache clean --force

COPY apps/api apps/api
COPY packages/shared packages/shared

ENV NODE_ENV=production
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/healthz >/dev/null || exit 1
WORKDIR /app/apps/api
CMD ["node", "--import", "tsx", "src/index.ts"]

# ─────────────────────────────────────────────────────────────
# GameNet Management System — production Dockerfile
# Multi-stage build → small final image (~150MB)
# ─────────────────────────────────────────────────────────────

# ── Stage 1: deps (cached) ──
FROM docker.arvancloud.ir/library/node:22-slim AS deps
WORKDIR /app
RUN apt-get update -qq \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund --ignore-scripts
RUN npx prisma generate

# ── Stage 2: build ──
FROM docker.arvancloud.ir/library/node:22-slim AS builder
WORKDIR /app
RUN apt-get update -qq \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package*.json ./
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV DATABASE_URL="file:./build.db"
RUN npx prisma generate \
  && npx prisma db push --skip-generate \
  && npm run build

# ── Stage 3: runner (minimal) ──
FROM docker.arvancloud.ir/library/node:22-slim AS runner
WORKDIR /app
RUN apt-get update -qq \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_URL="file:/data/dev.db"
# This repository is the staging deployment; set to 0 to stop creating demo fixtures.
ENV SEED_DEMO_DATA=1
ENV ALLOW_MOCK_GATEWAY=1

# Non-root user
RUN groupadd -r app && useradd -r -g app -m -d /home/app app

# Standalone output (Next.js 15)
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
# Prisma client + CLI for schema push on boot
COPY --from=builder --chown=app:app /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=app:app /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder --chown=app:app /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder --chown=app:app /app/prisma ./prisma
COPY --from=builder --chown=app:app /app/scripts/seed-demo.cjs ./scripts/seed-demo.cjs

# Persistent data dir for SQLite
RUN mkdir -p /data && chown app:app /data

# Boot script: ensure schema + (optional) seed → start server
COPY --chown=app:app docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

USER app
EXPOSE 3000
VOLUME ["/data"]

ENTRYPOINT ["/entrypoint.sh"]

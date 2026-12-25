# Guranda API image for the Hostinger VPS.
# Build context is a `git archive` of the repo root (no node_modules, no .env).
FROM node:22-bookworm-slim

# openssl: Prisma engines. ffmpeg: video transcoding. python3/make/g++: native addons.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates ffmpeg python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .

# Install only the API and the shared types workspace (skip mobile/website).
RUN npm ci --include=dev -w api -w @mxit2/types --include-workspace-root --no-audit --no-fund

# Builds packages/types first (turbo ^build), then prisma generate + nest build.
RUN npx turbo run build --filter=api

ENV NODE_ENV=production PORT=3001
WORKDIR /app/apps/api
EXPOSE 3001

# Sync the schema on boot (same as Render's build step), then start.
CMD ["sh", "-c", "npx prisma db push --skip-generate && node dist/main"]

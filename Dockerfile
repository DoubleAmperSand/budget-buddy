# syntax=docker/dockerfile:1
#
# Budget Manager — single image: Express API + built React frontend.
# Built and pushed by .github/workflows/docker.yml on every push to main.
#
# Layout inside the image mirrors the repo so the server's own path logic
# (backend/dist -> ../../frontend/dist) works unchanged:
#   /app/backend/dist      compiled API
#   /app/frontend/dist     built SPA + PWA service worker
#   /data                  SQLite database + backups  (mount this!)

ARG NODE_VERSION=20

# ── Frontend build ───────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ── Backend build ────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS backend
# Prisma's query engine needs OpenSSL to be present when the client is generated
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npx prisma generate && npm run build \
    # Drop TypeScript, tsx, @types/* — keeps prisma (a runtime dependency) and
    # the generated client in node_modules/.prisma
    && npm prune --omit=dev --no-audit --no-fund

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=backend  /app/backend/package.json  ./backend/package.json
COPY --from=backend  /app/backend/node_modules  ./backend/node_modules
COPY --from=backend  /app/backend/dist          ./backend/dist
COPY --from=backend  /app/backend/prisma/schema.prisma ./backend/prisma/schema.prisma
COPY --from=frontend /app/frontend/dist         ./frontend/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data

# Stamped by CI so you can see which commit a running container came from
ARG GIT_SHA=dev
ENV APP_VERSION=${GIT_SHA}

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=file:/data/budget.db \
    TZ=Pacific/Auckland \
    PUID=99 \
    PGID=100

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "backend/dist/index.js"]

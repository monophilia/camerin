# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM oven/bun:1.4.5-slim AS bun

FROM --platform=$BUILDPLATFORM node:24-slim AS builder
ENV CI=true \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN corepack enable && corepack prepare pnpm@12.15.0 --activate

WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN pnpm build:relay

FROM node:24-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /app /data \
 && chown node:node /data

WORKDIR /app
COPY --from=builder /build/dist/relay/relay.js /app/relay.js
COPY assets /app/assets

ENV NODE_ENV=production \
    HOME=/home/node \
    CAMERIN_DATA_DIR=/data \
    CAMERIN_ASSET_ROOT=/app/assets \
    CAMERIN_HOST=0.0.0.0 \
    CAMERIN_PORT=47821

EXPOSE 47821
STOPSIGNAL SIGTERM
USER node
ENTRYPOINT []
CMD ["node", "/app/relay.js"]

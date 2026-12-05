# Dramasaku Studio — Linux / Coolify Staging Image (baseline f14f694, paid OFF)
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy application source (pure Node.js >=22.13 ESM + node:sqlite; zero runtime npm deps)
COPY --chown=node:node package.json ./
COPY --chown=node:node apps ./apps
COPY --chown=node:node packages ./packages
COPY --chown=node:node scripts ./scripts

# Separate persistent data volume with strict POSIX 0700 ownership for non-root node user
RUN mkdir -p /data && chown -R node:node /data && chmod 0700 /data

USER node

ENV NODE_ENV=production \
    PORT=4184 \
    DRAMASAKU_DATA_DIR=/data \
    DRAMASAKU_CONTAINER_BIND=1 \
    STUDIO_OFFLINE=1

VOLUME ["/data"]
EXPOSE 4184

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'BODY=$(curl --fail --silent "http://127.0.0.1:${PORT:-4184}/api/health") && echo "$BODY" | grep -q "\"ok\":true"'

CMD ["node", "scripts/start-staging-console.mjs"]

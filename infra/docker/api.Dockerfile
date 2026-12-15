# NestJS API image (T50).
#
# The build context is the repository root because the API needs contracts/v1
# at runtime. No secrets are passed as build args; runtime configuration comes
# from the per-service Compose `environment:` allowlist (#13).

FROM node:22-bookworm-slim AS base

# Prisma needs OpenSSL both to detect the engine target and to run at runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*


FROM base AS deps

WORKDIR /app/apps/api

COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci --no-audit --no-fund


FROM base AS build

WORKDIR /app/apps/api

COPY --from=deps /app/apps/api/node_modules ./node_modules
COPY apps/api/package.json apps/api/package-lock.json ./
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/nest-cli.json ./
COPY apps/api/prisma ./prisma
COPY apps/api/src ./src

RUN npm run prisma:generate \
    && npm run build


FROM base AS runner

# Prisma writes its engine/cache files under HOME; /tmp is writable for the
# non-root user. NODE_ENV is intentionally provided by Compose, not baked here.
ENV HOME=/tmp \
    TMPDIR=/tmp

WORKDIR /app/apps/api

COPY --from=build --chown=node:node /app/apps/api/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./dist
COPY --from=build --chown=node:node /app/apps/api/prisma ./prisma
COPY --from=build --chown=node:node /app/apps/api/package.json ./package.json
# ts-node runs the operator DLQ replay script against the TypeScript helper
# sources, so the script, src and tsconfig are present in the runtime image.
COPY --chown=node:node apps/api/src ./src
COPY --chown=node:node apps/api/scripts ./scripts
COPY --chown=node:node apps/api/tsconfig.json ./tsconfig.json
COPY --chown=node:node contracts/v1 /app/contracts/v1
COPY --chown=node:node config/strategy_catalog.json /app/config/strategy_catalog.json

USER node

EXPOSE 3001

STOPSIGNAL SIGTERM

CMD ["node", "dist/main.js"]

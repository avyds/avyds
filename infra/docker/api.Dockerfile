# NestJS API image (T50).
#
# The build context is the repository root because the API needs contracts/v1
# at runtime. No secrets are passed as build args; runtime configuration comes
# from the per-service Compose `environment:` allowlist (#13).
#
# Issue #30: the base image is pinned by manifest-list digest. Keep the
# readable tag in the comment and update the digest with the procedure in
# docs/guides/SAAS_OPERATIONS_FA.md section 22.
FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS base
# node:22-bookworm-slim as of 2026-12-16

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
COPY apps/api/scripts ./scripts
COPY apps/api/src ./src

RUN npm run prisma:generate \
    && npm run build


# Issue #30: production-only dependencies for the runtime image. The Prisma
# client generated in `build` is copied on top below because `npm ci
# --omit=dev` installs the package but does not generate it.
FROM base AS prod-deps

WORKDIR /app/apps/api

COPY apps/api/package.json apps/api/package-lock.json ./
# --omit=optional additionally skips @prisma/client's optional peer deps
# (the prisma CLI and typescript are devOptional in the lockfile), which npm
# would otherwise install even with --omit=dev. Neither is used by the
# running API; the tools stage below keeps the full tree for
# migrate/seed/operator scripts.
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund


# Issue #30: owner-side tooling image used by the one-shot `migrate` service
# and the ts-node operator scripts (admin:grant, dlq:requeue, seed:e2e-admin).
# It intentionally keeps the full dependency tree, src/, scripts/ and the
# tsconfig files; the slim `runner` below must never be used for them.
FROM build AS tools

ENV HOME=/tmp \
    TMPDIR=/tmp

COPY --chown=node:node contracts/v1 /app/contracts/v1
COPY --chown=node:node config/strategy_catalog.json /app/config/strategy_catalog.json

USER node

CMD ["sh", "-c", "npm run prisma:migrate:deploy && npm run prisma:seed"]


# Issue #30: slim runtime = prod deps + dist + the assets the long-running API
# reads (Prisma schema/migrations are kept for parity with the migrate tooling
# and `prisma db execute` debugging, contracts/v1 and the strategy catalog).
# This is the LAST stage, so a plain `docker build` (Compose `build` for the
# api service) produces the runtime image, never the tools one.
FROM base AS runner

# Prisma writes its engine/cache files under HOME; /tmp is writable for the
# non-root user. NODE_ENV is intentionally provided by Compose, not baked here.
ENV HOME=/tmp \
    TMPDIR=/tmp

WORKDIR /app/apps/api

COPY --from=prod-deps --chown=node:node /app/apps/api/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=node:node /app/apps/api/dist ./dist
COPY --from=build --chown=node:node /app/apps/api/prisma ./prisma
COPY --chown=node:node apps/api/package.json ./package.json
COPY --chown=node:node contracts/v1 /app/contracts/v1
COPY --chown=node:node config/strategy_catalog.json /app/config/strategy_catalog.json

USER node

EXPOSE 3001

STOPSIGNAL SIGTERM

CMD ["node", "dist/main.js"]

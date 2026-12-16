# Next.js standalone image (T50).
#
# The build context is the repository root: the web typecheck imports fixtures
# from contracts/v1, so the image build mirrors the repository layout instead of
# flattening apps/web into /app. There is no apps/web/public directory today, so
# no public COPY is declared; adding an unconditional COPY would fail every
# build. If public assets are added later, add the COPY here.
#
# Issue #30: every base image is pinned by manifest-list digest. The readable
# tag is node:22-bookworm-slim (as of 2026-12-16); update the digest with the
# procedure in docs/guides/SAAS_OPERATIONS_FA.md section 22.

FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS deps

WORKDIR /app/apps/web

COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund


FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS build

ENV NEXT_TELEMETRY_DISABLED=1

# Absolute site URL baked into build-time prerender (RSS/sitemap).
# Runtime ISR revalidation uses the container's WEB_PUBLIC_URL afterwards.
ARG WEB_PUBLIC_URL=http://localhost:3000
ENV WEB_PUBLIC_URL=$WEB_PUBLIC_URL

WORKDIR /app/apps/web

COPY --from=deps /app/apps/web/node_modules ./node_modules
COPY apps/web ./
COPY contracts/v1 /app/contracts/v1

RUN npm run build


FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS runner

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./.next/static

USER node

EXPOSE 3000

STOPSIGNAL SIGTERM

CMD ["node", "server.js"]

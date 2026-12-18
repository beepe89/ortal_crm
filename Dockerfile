FROM node:22-alpine AS base
WORKDIR /app

FROM base AS deps
RUN apk add --no-cache libc6-compat openssl
COPY package.json package-lock.json ./
COPY prisma ./prisma/
RUN npm ci --no-audit --no-fund && npx prisma generate

# Seed des données de démo : dépendances + code partagé (lib/), sans build Next
FROM deps AS seed
COPY tsconfig.json ./
COPY lib ./lib
COPY tests/fixtures ./tests/fixtures
# uploads volume shared with the app (written as uid 1001, like the app)
RUN mkdir -p /app/var/uploads && chown -R 1001:1001 /app/var

# Worker: scheduled jobs (reminders, compliance, cleanup) run with tsx, outside the Next.js process
FROM deps AS worker
ENV HOME=/tmp
COPY tsconfig.json ./
COPY lib ./lib
COPY worker ./worker
COPY tests/fixtures ./tests/fixtures
RUN mkdir -p /app/var/uploads /app/var/mail && chown -R 1001:1001 /app/var
USER 1001
CMD ["npx", "tsx", "worker/index.ts"]

FROM base AS builder
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN apk add --no-cache openssl
# CLI Prisma (version verrouillée) pour "prisma migrate deploy" au démarrage ; la copie depuis deps n'embarque pas ses dépendances
RUN npm install -g prisma@6.19.3 --no-audit --no-fund && npm cache clean --force
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=deps /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=deps /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=deps /app/prisma ./prisma
COPY --chmod=755 docker-entrypoint.sh ./
# fixtures of the fake providers (LLM, company directory), used when no API key is configured
COPY --from=builder /app/tests/fixtures ./tests/fixtures
# pdf-parse loads its bundled pdf.js with a computed path that output tracing cannot see
COPY --from=deps /app/node_modules/pdf-parse ./node_modules/pdf-parse
RUN mkdir -p /app/var/uploads /app/var/mail && chown -R nextjs:nodejs /app/var
USER nextjs
EXPOSE 3000
CMD ["./docker-entrypoint.sh"]

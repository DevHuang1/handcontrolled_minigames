FROM node:20-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --only=production

FROM base AS builder
WORKDIR /app
# NEXT_PUBLIC_* values are inlined by Next at build time. The default (empty)
# makes the client derive a same-origin /ws/multiplayer socket, which Caddy
# proxies to the backend; set it only for a split-origin deployment.
ARG NEXT_PUBLIC_MULTIPLAYER_WS_URL=
ARG NEXT_PUBLIC_EMOTION_BACKEND=
ENV NEXT_PUBLIC_MULTIPLAYER_WS_URL=$NEXT_PUBLIC_MULTIPLAYER_WS_URL
ENV NEXT_PUBLIC_EMOTION_BACKEND=$NEXT_PUBLIC_EMOTION_BACKEND
COPY package.json package-lock.json* ./
RUN npm ci
COPY . .
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Keep the standalone server from assuming a multi-gigabyte machine. Compose
# can override this when the VPS has more headroom.
ENV NODE_OPTIONS=--max-old-space-size=512

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
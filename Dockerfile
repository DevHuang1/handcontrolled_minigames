FROM node:20-alpine AS base

# Optional Rust/WASM core for the glyph recognizer. Keeping it in a separate
# stage means the Node image never needs a Rust toolchain, and the compiled
# .wasm is copied into public/wasm before Next builds the standalone app.
FROM rust:alpine AS glyph-wasm
WORKDIR /src
RUN rustup target add wasm32-unknown-unknown
COPY rust ./rust
RUN cargo build --release --target wasm32-unknown-unknown \
    --manifest-path rust/glyph-recognizer/Cargo.toml

# Small export target for local verification:
#   docker buildx build --target glyph-wasm-artifact \
#     --output type=local,dest=public/wasm .
FROM scratch AS glyph-wasm-artifact
COPY --from=glyph-wasm /src/rust/glyph-recognizer/target/wasm32-unknown-unknown/release/glyph_recognizer.wasm /glyph_recognizer.wasm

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
RUN mkdir -p public/wasm
COPY --from=glyph-wasm /src/rust/glyph-recognizer/target/wasm32-unknown-unknown/release/glyph_recognizer.wasm ./public/wasm/glyph_recognizer.wasm
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Railway injects PORT and must reach the app on 0.0.0.0. Standalone
# server.js consumes both variables at runtime.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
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
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" >/dev/null || exit 1
CMD ["node", "server.js"]
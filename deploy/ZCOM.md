# Z.com / generic Docker VPS

This deploys the full stack as three containers: Next.js frontend, FastAPI
backend, and Caddy for automatic HTTPS.

## Requirements

- A Docker-capable Linux VPS (x86-64 for the bundled Stockfish binary).
- DNS `A`/`AAAA` for `DOMAIN` pointing at the VPS.
- Inbound `80/tcp`, `443/tcp`, and `443/udp` (HTTP/3).

## Deploy

```sh
cp deploy/zcom.settings.example deploy/zcom.settings
# edit DOMAIN, PUBLIC_ORIGIN and optional API keys in zcom.settings
docker compose -f deploy/docker-compose.zcom.yml \
  --env-file deploy/zcom.settings up -d --build
```

Caddy obtains a trusted certificate automatically. Open:

```text
https://z.com
```

The HTTPS origin is required for iPhone gyro steering and for the QR phone
controller to use motion sensors.

## Services

| Service | Port | Health |
| --- | --- | --- |
| `sentio-frontend` | 3000 (internal) | `/api/health` |
| `sentio-backend` | 8000 (internal) | `/health` |
| `caddy` | 80/443 (public) | TLS/routing |

Caddy proxies `/ws/*` directly to the backend and everything else to Next.js.
The frontend's `/api/race-relay` therefore stays same-origin, so solo AI phone
steering works without the multiplayer WebSocket server.

## Updating

```sh
docker compose -f deploy/docker-compose.zcom.yml \
  --env-file deploy/zcom.settings up -d --build
```

## Notes

- Replace `z.com` in `zcom.settings.example` if that is not the domain you own.
- If the host is ARM, replace the Stockfish download in `Dockerfile.backend`
  with the matching ARM build.
- The Rust/WASM glyph recognizer is compiled in the frontend Docker build; the
  TypeScript recognizer remains the fallback.
- For Railway instead of Z.com, use `deploy/railway/README.md`.

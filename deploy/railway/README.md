# Railway deployment

Two Railway services are needed:

| Service | Dockerfile | Config-as-code |
| --- | --- | --- |
| `sentio-frontend` | `Dockerfile` | `deploy/railway/frontend.railway.json` |
| `sentio-backend` | `Dockerfile.backend` | `deploy/railway/backend.railway.json` |

## 1. Create both services

Create a Railway project, then add two services from this repository. For each
service open **Settings → Config-as-code** and use the path in the table above.

Railway injects `PORT`; both images already listen on `0.0.0.0:$PORT` and expose
health endpoints:

- Frontend: `/api/health`
- Backend: `/health`

## 2. Backend

Generate a **public domain** for `sentio-backend` so browsers can reach the
multiplayer WebSocket. Set:

```text
BACKEND_CORS_ORIGINS=https://<frontend-public-domain>
STOCKFISH_POOL_SIZE=1
STOCKFISH_THREADS=1
STOCKFISH_HASH_MB=8
WHISPER_IDLE_UNLOAD_SECONDS=300
OMP_NUM_THREADS=1
MALLOC_ARENA_MAX=2
SAVE_RECORDINGS=0
```

Optional:

```text
COACH_LLM_ENABLED=false
COACH_LLM_BASE_URL=
COACH_LLM_MODEL=
COACH_LLM_API_KEY=
GROQ_API_KEY=
GEMINI_API_KEY=
ELEVENLABS_API_KEY=
ASSEMBLYAI_API_KEY=
```

## 3. Frontend

First generate the frontend public domain. Then set these service variables.

Runtime backend URLs use Railway private networking:

```text
BOT_MOVE_API_URL=http://sentio-backend.railway.internal:8000/api/bot-move
BACKEND_PROLOG_API_URL=http://sentio-backend.railway.internal:8000/api/prolog-advice
BACKEND_TRANSCRIBE_URL=http://sentio-backend.railway.internal:8000/api/transcribe
BACKEND_TTS_URL=http://sentio-backend.railway.internal:8000/tts
COACH_LLM_ENABLED=false
COACH_LLM_BASE_URL=
COACH_LLM_MODEL=
COACH_LLM_API_KEY=
NODE_OPTIONS=--max-old-space-size=512
```

Build-time variables (inlined by Next, so they must be present **before** the
frontend build):

```text
NEXT_PUBLIC_MULTIPLAYER_WS_URL=wss://<backend-public-domain>/ws/multiplayer
NEXT_PUBLIC_EMOTION_BACKEND=blendshapes
```

Because the WebSocket is not same-origin on Railway, the absolute `wss://`
backend URL is required. Set `BACKEND_CORS_ORIGINS` on the backend to the
frontend HTTPS domain, then redeploy the frontend after changing any
`NEXT_PUBLIC_*` variable.

## 4. Custom domain

Add the frontend custom domain in Railway (for example `z.com`) and point DNS at
Railway. Railway handles HTTPS automatically, which is also what makes iPhone
gyro steering work. Add the backend public domain to `NEXT_PUBLIC_MULTIPLAYER_WS_URL`
and update backend CORS when using custom domains.

## Notes

- The frontend Docker image compiles the optional Rust/WASM glyph recognizer.
  The TypeScript recognizer remains a fallback if that build stage is skipped.
- The backend Dockerfile downloads an x86-64 Stockfish binary. Railway builds are
  x86-64. For ARM hosts, use an ARM Stockfish build instead.

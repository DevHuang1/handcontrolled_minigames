# ♟️ Sentio — Emotion-Adaptive Chess Agent

> _Latin for "I feel" — a chess engine that reads your emotions and adapts in real time._

**Sentio** is a full-stack chess application where you play against a **Stockfish AI** engine whose difficulty adapts based on your **detected emotional state** via webcam. It also features an **LLM-powered coaching chat** for position analysis and encouragement, **voice-controlled moves** (primarily in Burmese), and a **3D board simulation**.

---

## ✨ Features

- **🎮 Play chess** against Stockfish — click-to-move interface with full legal move validation
- **😊 Emotion-aware engine** — webcam reads your expressions (calm, focused, frustrated, etc.) and adjusts ELO (1320–3190), depth, and skill level on the fly
- **🤖 LLM coach** — ask for advice on any position; get natural-language analysis with clickable "Play [move]" buttons
- **🦉 The Logician (Prolog)** — symbolic chess reasoning from a SWI-Prolog knowledge base (`prolog/ai_system.pl`): an explainable position assessment (material, center, development, king safety, mobility, pawn structure), threat detection, scored clickable candidate moves, and prioritized advice for pins, forks, hanging pieces, openings, and endgames
- **🎙️ Voice moves** — speak moves (Burmese / English) to play them, backed by local Whisper, Gemini, ElevenLabs, or AssemblyAI transcription
- **💬 Voice Coach** — ask the AI coach a question in Burmese by voice; it answers in natural Burmese and can read the reply aloud via server-side TTS
- **🕹️ 3D simulation** — toggle a Three.js board view that mirrors the game
- **🎮 3D hand minigames** — a `/minigames` hub with checkers, Wand Duel, Ping Pong, Air Hockey and Badminton, all sharing hand tracking, room codes, face cameras and emotes
- **🎭 Avatar studio** — swap the player and Sentio opponent characters in the 3D arena (Classic/Knight/Scholar/Cyber and Sentio/Titan/Oracle/Scout, persisted between sessions); the rigs, hand tracking and game state stay intact
- **👋 Player emotes** — wave, thumbs up, bow, shrug, flex or salute with the human avatar; emotes are suspended during grabs and relayed to your opponent in multiplayer, where they appear as a bubble on the shared camera card
- **🎨 Light / dark theme** — full light-mode styling via Tailwind v4 `light:` variants
- **💬 Bot trash talk** — the engine taunts or supports you based on your detected emotion
- **🎛️ Manual override** — switch to manual emotion selection at any time
- **👑 Promotion picker** — choose queen / rook / bishop / knight when promoting
- **↩️ Undo** — take back your last move pair (button or `Ctrl/Cmd+Z`); cancels any in-flight engine request
- **💡 Hints** — ask the engine for a strong candidate move, highlighted on the board (5s cooldown)
- **📊 Eval bar** — live engine evaluation beside the board from a shallow search
- **📖 Opening names** — the current opening (with ECO code) shown in the moves panel
- **📄 PGN export** — download any finished game as a PGN file
- **💾 Persistent replays** — saved replay games survive page refreshes

---

## 🧱 Tech Stack

### Frontend

| Technology                                                                                                       | Purpose                                     |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| ![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat&logo=nextdotjs&logoColor=white)                | React framework (App Router)                |
| ![React](https://img.shields.io/badge/React-61DAFB?style=flat&logo=react&logoColor=black)                        | UI library                                  |
| ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)         | Type safety                                 |
| ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white)    | Styling (v4)                                |
| ![chess.js](https://img.shields.io/badge/chess.js-000000?style=flat&logo=chess&logoColor=white)                  | Game logic & move validation                |
| ![react-chessboard](https://img.shields.io/badge/react--chessboard-5B4638?style=flat&logo=chess&logoColor=white) | Interactive chessboard UI                   |
| ![face-api.js](https://img.shields.io/badge/face--api.js-FF6F00?style=flat&logo=openface&logoColor=white)        | Browser-based facial expression recognition |
| ![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat&logo=threedotjs&logoColor=white)             | 3D board simulation                         |
| ![Three.js](https://img.shields.io/badge/CSS--Variables-1572B6?style=flat&logo=css3&logoColor=white)             | Theme switching (`light`/`dark`)            |

### Backend

| Technology                                                                                                    | Purpose                                    |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| ![Python](https://img.shields.io/badge/Python-3776AB?style=flat&logo=python&logoColor=white)                  | Backend language                           |
| ![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat&logo=fastapi&logoColor=white)               | REST API framework                         |
| ![Uvicorn](https://img.shields.io/badge/Uvicorn-000000?style=flat&logo=uvicorn&logoColor=white)               | ASGI server                                |
| ![Stockfish](https://img.shields.io/badge/Stockfish-5B4638?style=flat&logo=chess&logoColor=white)             | Chess engine                               |
| ![faster-whisper](https://img.shields.io/badge/faster--whisper-FF6F00?style=flat&logo=openai&logoColor=white) | Local Burmese speech-to-text (CTranslate2) |

### AI / ML

| Technology                                                                                                               | Purpose                                          |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| ![LM Studio](https://img.shields.io/badge/LM_Studio-FF6F00?style=flat&logo=openai&logoColor=white)                       | Local LLM inference for coaching                 |
| ![face-api.js](https://img.shields.io/badge/face--api.js_TinyFaceDetector-FF6F00?style=flat&logo=opencv&logoColor=white) | Lightweight face detection & expression analysis |
| ![Groq](https://img.shields.io/badge/Groq-F55036?style=flat&logo=groq&logoColor=white)                                   | Cloud LLM inference for coaching (default)       |
| ![ElevenLabs](https://img.shields.io/badge/ElevenLabs-000000?style=flat&logo=elevenlabs&logoColor=white)                 | Cloud speech transcription (scribe_v2)           |
| ![AssemblyAI](https://img.shields.io/badge/AssemblyAI-00A5A8?style=flat&logo=assemblyai&logoColor=white)                 | Cloud speech transcription (universal)           |
| ![Gemini](https://img.shields.io/badge/Gemini-4285F4?style=flat&logo=google&logoColor=white)                             | Cloud speech transcription (gemini-2.0-flash)    |

---

## 🏗️ Architecture

```
┌────────────────────────────────────────────────┐
│                   Browser                       │
│  ┌──────────────┐  ┌────────────────────────┐  │
│  │   Chessboard  │  │   Coach Chat Panel     │  │
│  │  (react-chess │  │   (LLM conversation)   │  │
│  │   board)      │  │                        │  │
│  └──────┬───────┘  └──────────┬─────────────┘  │
│         │                     │                 │
│  ┌──────┴───────┐  ┌──────────┴─────────────┐  │
│  │  chess.js    │  │  /api/coach (Route      │  │
│  │  (validation)│  │  Handler → Groq/LM      │  │
│  └──────┬───────┘  │  Studio)                │  │
│         │          └──────────┬─────────────┘  │
│  ┌──────┴─────────────────────┴─────────────┐  │
│  │         Next.js App (Server Layer)        │  │
│  │    Route: /api/bot-move (proxies to      │  │
│  │          Python backend)                  │  │
│  │    Route: /api/transcribe (voice moves    │  │
│  │          → local Whisper or cloud STT)    │  │
│  └──────────────────┬──────────────────────┘  │
└─────────────────────┼─────────────────────────┘
                      │ HTTP
┌─────────────────────┴─────────────────────────┐
│           Python Backend (FastAPI)             │
│  ┌──────────────────────────────────────────┐  │
│  │        POST /api/bot-move                │  │
│  │   { fen, emotion } → { botMove, profile }│  │
│  │        POST /api/transcribe              │  │
│  │   audio → Burmese text (faster-whisper)  │  │
│  └──────────────────┬───────────────────────┘  │
│                     │                          │
│  ┌──────────────────┴───────────────────────┐  │
│  │            Stockfish Engine               │  │
│  │   (per-request isolated instance)         │  │
│  └──────────────────────────────────────────┘  │
└────────────────────────────────────────────────┘
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js ≥ 18
- Python ≥ 3.10
- Stockfish engine binary (included at `backend/stockfish` for macOS)
- faster-whisper + a CTranslate2 Burmese model at `backend/models/whisper-small-burmese-v2-ct2` (for local voice moves)
- _(Optional)_ **SWI-Prolog** (`brew install swi-prolog`) + `pip install pyswip python-chess` in the backend venv — powers the Logician panel. `backend/swipl_runtime.py` handles the macOS app-bundle library paths automatically, so no `DYLD_LIBRARY_PATH` setup is required. Without SWI-Prolog, everything else works and the Logician tab shows a setup hint.

### 1. Install dependencies

```bash
npm install
```

### 2. Set up the Python backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

To enable **local Burmese voice moves**, convert the `bobolink/whisper-small-burmese-v2` model to CTranslate2:

```bash
python scripts/convert_burmese_to_ct2.py
```

This writes `backend/models/whisper-small-burmese-v2-ct2`.

### 3. Configure environment

Create `.env.local` in the project root and add the variables you need (see table below):

| Variable                 | Default                                   | Description                                       |
| ------------------------ | ----------------------------------------- | ------------------------------------------------- |
| `BOT_MOVE_API_URL`       | `http://127.0.0.1:8000/api/bot-move`      | Python backend endpoint                           |
| `COACH_LLM_ENABLED`      | `true`                                    | Enable/disable LLM coach                          |
| `COACH_LLM_BASE_URL`     | `http://127.0.0.1:1234/v1`                | LM Studio API base URL                            |
| `COACH_LLM_MODEL`        | `qwen2.5-7b-instruct`                     | Model name in LM Studio                           |
| `GROQ_API_KEY`           | —                                         | Groq API key (default coach provider)             |
| `COACH_GROQ_MODEL`       | `llama-3.3-70b-versatile`                 | Groq model for coaching                           |
| `BACKEND_PROLOG_API_URL` | `http://127.0.0.1:8000/api/prolog-advice` | Backend Prolog advice endpoint (Logician)         |
| `BACKEND_TRANSCRIBE_URL` | `http://localhost:8000/api/transcribe`    | Local Whisper transcription endpoint              |
| `GEMINI_API_KEY`         | —                                         | Google Gemini key (speech + transcribe fallback)  |
| `GEMINI_MODEL`           | `gemini-3.8-flash`                        | Gemini model for transcription                    |
| `ELEVENLABS_API_KEY`     | —                                         | ElevenLabs key (scribe_v2 transcription + multilingual TTS) |
| `ELEVENLABS_MODEL`       | `scribe_v2`                               | ElevenLabs transcription model                    |
| `ASSEMBLYAI_API_KEY`     | —                                         | AssemblyAI key (universal transcription)          |
| `ELEVENLABS_TTS_MODEL`   | `eleven_multilingual_v2`                  | ElevenLabs TTS model (supports Burmese)           |
| `ELEVENLABS_TTS_VOICE_ID`| stock voice                               | ElevenLabs voice id for read-aloud replies        |
| `STOCKFISH_PATH`         | —                                         | Optional custom Stockfish binary path             |
| `STOCKFISH_POOL_SIZE`    | `4` (VPS: `1`)                             | Backend: number of persistent Stockfish instances |
| `STOCKFISH_THREADS`      | `2` (VPS: `1`)                             | Backend: search threads per Stockfish instance     |
| `STOCKFISH_HASH_MB`      | `16` (VPS: `8`)                            | Backend: hash table size per Stockfish instance   |
| `WHISPER_IDLE_UNLOAD_SECONDS` | `300`                                | Backend: free local Whisper weights after this idle time (`0` keeps warm) |
| `BACKEND_CORS_ORIGINS`   | `http://localhost:3000,...`               | Backend: comma-separated allowed origins          |
| `SAVE_RECORDINGS`        | off (`1` to enable)                       | Backend: opt-in saving of raw mic recordings      |
| `NEXT_PUBLIC_MULTIPLAYER_WS_URL` | derived                          | Room socket for the 3D human-vs-human arena. Defaults to `ws://<host>:8000/ws/multiplayer` on localhost/docker and same-origin `/ws/multiplayer` in production |

### 4. Start the backend

```bash
cd backend
./start-backend.sh
```

The script uses the active virtualenv (or `python3.13` when available) and
sets up the SWI-Prolog library paths automatically. Running `python -m uvicorn
main:app --host 0.0.0.0 --port 8000` directly also works: the backend prepares
the SWI-Prolog/pyswip runtime on first use.

The Logician panel now reports whether the backend is unreachable or whether
SWI-Prolog/pyswip is missing. In both cases, make sure this backend process is
running and `curl http://127.0.0.1:8000/health` succeeds.

### 5. Build and start the frontend

```bash
npm run build
npm run start
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

> **The dev server is disabled by default.** Turbopack development compilation
> of this app's three.js / MediaPipe / face-api graph has repeatedly pegged
> every CPU core and exhausted memory on the target Mac, freezing the desktop.
> `npm run dev` refuses to start, and `next.config.ts` blocks direct
> `next dev` / `npx next dev` before Turbopack starts. Use the production
> server instead:
>
> ```bash
> npm run build
> npm run start
> ```
>
> A deliberate override exists for development:
> `SENTIO_ALLOW_DEV=1 npm run dev`. It runs at low scheduler priority under a
> watchdog that samples the whole process tree every 250 ms and kills it above
> 45% CPU, 1 GB RSS, low free memory, or high load. Turbopack's dev filesystem
> cache is disabled because it grew past 500 MB and its write/compaction alone
> burned ~30 seconds of CPU.

Check backend readiness (including local Whisper model status):

```bash
curl http://127.0.0.1:8000/health
```

> **Note:** If you see `ERR_CONNECTION_REFUSED` or the Logician reports the
> backend is unreachable, make sure the Python backend is running on port
> `8000`.

---

## 🧩 Emotion → Engine Profiles

| Emotion       | Depth | Skill | ELO  |
| ------------- | ----- | ----- | ---- |
| 😰 Stressed   | 1     | 1     | 1320 |
| 😤 Frustrated | 2     | 3     | 1320 |
| 😌 Calm       | 4     | 6     | 1600 |
| 😐 Neutral    | 6     | 10    | 2000 |
| 🎯 Focused    | 8     | 15    | 2600 |
| 😎 Confident  | 10    | 20    | 3190 |

The webcam captures frames every **2.2 seconds**, runs **TinyFaceDetector + FaceExpressionNet**, buffers the last 3 readings, and sets the majority emotion automatically (ties keep the previous emotion to avoid flicker).

These profiles are defined once in [`lib/engineProfiles.ts`](lib/engineProfiles.ts) and mirrored by the Python backend — keep both in sync if you change them.

---

## 🎙️ Voice Moves

Open the Speech tab and select a transcription provider:

| Provider          | How it runs                                                         | Setup                                                           |
| ----------------- | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Local Whisper** | `backend/models/whisper-small-burmese-v2-ct2` via `/api/transcribe` | Run the conversion script (see below); zero cost, fully offline |
| **Gemini**        | Cloud `gemini-2.0-flash`                                            | `GEMINI_API_KEY`                                                |
| **ElevenLabs**    | Cloud `scribe_v2` with `language_code: mya`                         | `ELEVENLABS_API_KEY`                                            |
| **AssemblyAI**    | Cloud `universal` with a language code                              | `ASSEMBLYAI_API_KEY`                                            |

Spoken moves are parsed by `lib/speechParser.ts`, which understands Burmese phonetics (e.g. `မိဗျား` → Queen, `၏` → e-file, `အာ့` → f-file) plus standard algebraic notation, then resolved against the current legal moves.

---

## 🎙️ Burmese Voice Moves vs. Burmese Voice Coach

These are **two separate features** that reuse the same Burmese transcription backend but route to entirely different actions:

| | 🗣️ Voice Moves (Speech tab) | 🗣️ Voice Coach (AI Coach tab) |
|---|---|---|
| **What you say** | A chess command, e.g. `မြင်း f3 ကို` | A question, e.g. `ဒီအခြေအနေမှာ ဘယ်လိုရွှေ့သင့်လဲ` |
| **Flow** | record → `/api/transcribe` → `parseChessMove()` → validate → execute | record → `/api/transcribe` → editable transcript → `/api/coach` → chat reply → optional speak |
| **Output** | A legal move is played on the board | A Burmese coaching answer is shown and can be read aloud |

The two interfaces are kept visibly and logically separate. The Voice Move path is **unchanged** — it still requires the audio to resolve to a legal move before anything is executed. Voice Coach never auto-plays a move just because you asked a question; the existing typed-question rules (`questionWantsMove`) alone decide whether a `bestMove` is offered.

### How Burmese Voice Coach works

1. In the **AI Coach** tab, use the 🎙️ *Burmese Voice Coach* mic button (push-to-talk).
2. The browser records a short clip and posts it to `/api/transcribe` with `language=my` (reusing the exact providers below).
3. The raw transcript is shown in an **editable** text box so you can fix transcription errors before submitting.
4. On submit, `/api/coach` receives `{ fen, emotion, recentEmotions, question, mode, responseLanguage: "my", inputLanguage: "my", source: "voice-coach" }` and is instructed to answer in natural Burmese Unicode while keeping chess notation (`e4`, `Nf3`, `O-O`, `Qxd5`) and FEN values unchanged.
5. Each assistant reply gets a 🔊 **read aloud** speaker button. Press it (or enable *Read replies aloud*) to speak the reply in Burmese via server-side TTS. If TTS is unavailable, the visible Burmese text always remains available.

### Enabling Burmese voice input

Set up one of the transcription providers for `/api/transcribe` (server-side keys only):

| Provider    | Setup                                                          |
| ----------- | -------------------------------------------------------------- |
| **ElevenLabs** | `ELEVENLABS_API_KEY` (STT model `scribe_v2`, `language_code: mya`). Best recorded Burmese accuracy — leads the chain and returns native Myanmar script. |
| **Gemini**  | `GEMINI_API_KEY` — must be a real API key (`AIza…`), not an OAuth token (`AQ…`). Prompted to write Myanmar script. |
| **Groq**    | `GROQ_API_KEY` (Whisper large-v3 with a Burmese chess vocabulary prompt) |
| **AssemblyAI** | `ASSEMBLYAI_API_KEY`                                        |
| **Local Whisper** | Run `scripts/convert_burmese_to_ct2.py` to build the CT2 model; zero cost, fully offline, no key. Always the last resort in the Burmese chain. |

> **Transcription quality note:** Whisper-family engines (local and Groq) can
> hallucinate replacement-character soup or a non-Burmese script (Thai,
> Devanagari, Han) while returning HTTP 200. `/api/transcribe` therefore
> **gates every Burmese tier** — a result is accepted only when it actually
> contains Myanmar script (or a short chess token such as `O-O`) — and tries
> providers in quality order (ElevenLabs Scribe `mya` → Gemini → Groq →
> AssemblyAI → local Whisper), with the provider you pick in the Speech tab
> leading the chain. This stops one failing engine from shadowing a working
> one and keeps garbage out of the transcript box. The editable transcript in
> Voice Coach lets you correct any residual transcription error before asking.

### Configuring Burmese text-to-speech (TTS)

Server-side Burmese TTS supports three providers, tried in this order:

1. **Azure Speech (primary)** — ships dedicated, **generally available** Burmese neural voices (`my-MM-NilarNeural` female / `my-MM-ThihaNeural` male), so pronunciation is accurate. Configure:
   - `AZURE_SPEECH_KEY` — Azure Speech resource key
   - `AZURE_SPEECH_REGION` — e.g. `southeastasia`
   - `AZURE_TTS_VOICE_MY` — optional; defaults to `my-MM-NilarNeural` (use `my-MM-ThihaNeural` for a male voice)
2. **Local edge-tts bridge (recommended default)** — the Python backend exposes `POST /tts` using the open-source [`edge-tts`](https://pypi.org/project/edge-tts/) package, which serves the **same Azure-quality Burmese neural voices through Microsoft Edge's speech endpoint with no Azure account, key, or card required**. Requires only that the Python backend is running (`uvicorn main:app`) and `pip install edge-tts`. Voice overrides: `TTS_VOICE_MY` / `TTS_VOICE_EN`.
3. **ElevenLabs `eleven_multilingual_v2` (last resort)** — does **not officially list Burmese**, so pronunciation is approximate and can be poor. Used automatically when both Azure and the local bridge are unavailable or fail.

Credentials always stay server-side (`process.env`), never in the browser.

| Env var | Required | Purpose |
| ------- | -------- | ------- |
| `AZURE_SPEECH_KEY` | Optional | Azure Speech resource key (official path to best Burmese quality) |
| `AZURE_SPEECH_REGION` | With the key | e.g. `southeastasia` |
| `AZURE_TTS_VOICE_MY` | No | Defaults to `my-MM-NilarNeural` |
| `BACKEND_TTS_URL` | Recommended | Local edge-tts bridge URL (default: `http://localhost:8000/tts`) |
| `ELEVENLABS_API_KEY` | Fallback | ElevenLabs TTS/STT |
| `ELEVENLABS_TTS_VOICE_ID` | No | Free-plan-safe premade voice (default: Roger) |

The response includes an `X-TTS-Provider` header (`azure`, `edge`, `elevenlabs`, or `elevenlabs-fallback`) so you can see which path served the audio.

When every configured provider fails, the coach reply is still shown as text and the speaker button falls back (optionally) to the browser's own `SpeechSynthesis` **only if a Burmese voice is present**; otherwise it simply stays as text with a retry affordance. We do **not** assume any cloud or browser voice exists.

### Audio & privacy

- Microphone clips and transcripts are treated as sensitive data. API keys live server-side; nothing goes in `NEXT_PUBLIC_*`.
- Raw recordings are **not** logged, and full coaching text is not logged server-side.
- The microphone is only used while you are actively recording (push-to-talk) and all tracks are stopped when recording ends or the component unmounts.
- Generated speech is served as a short-lived audio buffer and `URL.revokeObjectURL()` is called after use — **no audio is stored permanently and no database is added** for coach audio.

> The `prolog/ai_system.pl` knowledge base is a **standalone declarative model** and is **not** part of the runtime voice-coaching service, which is implemented entirely in `app/api/transcribe`, `app/api/coach`, and `app/api/tts`.

---

## 🤝 Multiplayer 3D Hand Arena

The 3D arena also supports **human vs human** play. Open the 3D tab, press
**Play a friend**, create a room and share the six-character code (or the
`?mp=CODE` invite link). The host plays White, the guest plays Black, and each
side moves only its own pieces with its hand — grabbing an opponent piece is
rejected. Black sees the board rotated so their pieces sit nearest the camera.

What still works in this mode:

- **Hand tracking** runs locally in each browser against that player's own
  camera; the gesture loop is side-aware instead of assuming White.
- **Face sharing** shows the opponent in a picture-in-picture card with their
  live camera and detected emotion. The server relays emotion labels and
  WebRTC signalling; video travels peer-to-peer.
- **Face detection** reuses the arena camera stream, so multiplayer never
  opens a second `getUserMedia` capture on the same device.

Rules and latency settle on the FastAPI side: `backend/multiplayer.py` keeps
the authoritative `python-chess` board, validates every move, and broadcasts
the resulting FEN. Rooms live in memory (run uvicorn with **one worker**), and a
room closes two minutes after a player disconnects. WebRTC uses Google STUN
servers only; without a TURN server, strict corporate/symmetric NATs may lose
the camera feed while moves continue to work. Point
`NEXT_PUBLIC_MULTIPLAYER_WS_URL` at `wss://…/ws/multiplayer` when the frontend
and backend are served from different origins.

## ☁️ Deploy on an existing VPS with Caddy

`deploy/` plugs Sentio into the Caddy and Docker networks you already run — it
does **not** start a second proxy or publish 80/443.

- `docker-compose.vps.yml` builds the frontend/backend and joins the external
  network used by your Caddy container.
- `Caddyfile.snippet` is a site block to paste into your existing Caddyfile.
  It sends `/ws/*` to FastAPI (multiplayer rooms + WebRTC signalling) and
  everything else — pages, static assets and the Next.js `/api` routes — to
  the frontend.
- `docker-compose.host-caddy.yml` is an override for a Caddy daemon running
  directly on the host, which binds the two services to loopback.
- `vps.settings.example` holds the network name, origin and optional provider
  keys.

```bash
git clone https://github.com/DevHuang1/handcontrolled_minigames.git
cd handcontrolled_minigames
cp deploy/vps.settings.example deploy/vps.settings
```

Find the network your Caddy container is attached to and put it in
`EXTERNAL_NETWORK` (along with `DOMAIN`/`PUBLIC_ORIGIN`):

```bash
docker inspect <caddy-container> \
  --format '{{json .NetworkSettings.Networks}}'
```

Start the stack (the external network must already exist):

```bash
docker compose -f deploy/docker-compose.vps.yml \
  --env-file deploy/vps.settings up -d --build
```

Paste `deploy/Caddyfile.snippet` into the Caddyfile managed by your existing
Caddy, replace `chess.example.com` with your domain, and reload it:

```bash
docker exec <caddy-container> caddy reload --config /etc/caddy/Caddyfile
```

Caddy keeps terminating TLS; the browser's multiplayer socket resolves to
same-origin `wss://<domain>/ws/multiplayer` and Caddy proxies it to
`sentio-backend:8000`. If Caddy runs on the host instead of in Docker:

```bash
docker compose -f deploy/docker-compose.vps.yml \
  -f deploy/docker-compose.host-caddy.yml \
  --env-file deploy/vps.settings up -d --build
```

and use the `127.0.0.1` upstreams noted at the bottom of the snippet.

### RAM on a small VPS

`deploy/vps.settings.example` already applies the low-memory profile:

| Setting | VPS default | Why |
| --- | --- | --- |
| `STOCKFISH_POOL_SIZE` | `1` | Each engine is a process with its own hash table and threads |
| `STOCKFISH_THREADS` | `1` | Avoids CPU oversubscription on 1–2 vCPU boxes |
| `STOCKFISH_HASH_MB` | `8` | Hash is the largest per-engine allocation |
| `WHISPER_IDLE_UNLOAD_SECONDS` | `300` | Frees the ~200–400 MB CTranslate2 model after voice moves go quiet |
| `NODE_OPTIONS` | `--max-old-space-size=512` | Caps Next.js's default multi-gigabyte heap assumption |
| `BACKEND_MEMORY_LIMIT` | `768m` | Lets Docker reclaim the backend if it spikes |
| `FRONTEND_MEMORY_LIMIT` | `640m` | Same for the standalone Next server |

On a 1 GB VPS, also skip the local Whisper model (leave the `backend/models`
mount empty and use the cloud transcription fallback) and lower
`BACKEND_MEMORY_LIMIT` to `512m`. Check the real footprint with:

```bash
docker stats --no-stream
```

A 1–2 GB swapfile is cheap insurance against an OOM during a voice request:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Operational notes:

- Only your existing Caddy is internet-facing. Never publish the backend's
  port 8000 directly.
- Keep the backend at **one uvicorn worker** — multiplayer rooms live in
  memory, and the Dockerfile already runs it that way.
- To update: `git pull`, then rerun the same `docker compose ... up -d --build`
  command. Logs: `docker compose -f deploy/docker-compose.vps.yml logs -f`.
- For a split frontend/backend origin, set `NEXT_PUBLIC_MULTIPLAYER_WS_URL` in
  `deploy/vps.settings` **before** building; otherwise leave it empty.
- Local Burmese voice moves need the CTranslate2 model under
  `backend/models/`; the compose file mounts that folder read-only. The app
  falls back to cloud transcription (or disables the feature) without it.

## 🐳 Z.com / generic Docker VPS

`deploy/docker-compose.zcom.yml` is a self-contained stack: Next.js, FastAPI and
Caddy with automatic HTTPS. It publishes 80/443 and does not need an existing
Caddy container.

```bash
cp deploy/zcom.settings.example deploy/zcom.settings
# edit DOMAIN, PUBLIC_ORIGIN and optional keys
docker compose -f deploy/docker-compose.zcom.yml \
  --env-file deploy/zcom.settings up -d --build
```

See [`deploy/ZCOM.md`](deploy/ZCOM.md) for DNS, ARM and update notes. The HTTPS
origin is required for iPhone gyro steering.

## 🚂 Railway

Railway uses two services from this repository:

- Frontend: `Dockerfile`, config path `deploy/railway/frontend.railway.json`
- Backend: `Dockerfile.backend`, config path `deploy/railway/backend.railway.json`

Full service variables, private networking URLs and the build-time
`NEXT_PUBLIC_MULTIPLAYER_WS_URL` requirement are in
[`deploy/railway/README.md`](deploy/railway/README.md).

## 🎮 3D Hand Minigames

Open **`/minigames`** (linked from the landing page) for the camera-tracked
game hub.

### Checkers (live)

- **Fist** to grab a piece, **open palm** to drop it. Mouse/touch has the same
  select-then-click flow as a fallback.
- Full American/English draughts rules: mandatory captures, complete
  multi-jump chains, crowning, backwards-moving kings, 80-ply draw and wins
  when the opponent has no legal move.
- **Local pass-and-play** uses one screen and camera.
- **Online** reuses the chess room codes, reconnect, face cameras and emotes:
  White hosts the canonical board, Black sends moves for confirmation, and the
  canonical state is re-sent whenever a peer joins or reconnects.

### Wand Duel (live)

- Raise your **index finger** to draw, or draw with the mouse. Shapes are
  recognized geometrically:
  - **Circle** → 🛡️ Shield (absorbs the next spell)
  - **Triangle** → 🔥 Bolt (12 damage)
  - **Zigzag** → 🌩️ Lightning (20 damage)
- Live preview matching runs in a Web Worker. An optional Rust/WASM core can
  take over the matching hot path: run `npm run build:glyph-wasm` (requires the
  `wasm32-unknown-unknown` target) or build the production Docker image, which
  compiles it automatically. The TypeScript recognizer remains the fallback.
- Practice mode gives you a stationary training dummy so you can learn the
  glyphs without a second player.
- Online duels are host-authoritative: White owns health, shields and
  cooldowns; Black sends recognized spells, and the host broadcasts the new
  state and hit/shield events for both arenas' VFX.
- Room codes, reconnect, face cameras and emotes reuse the chess/checkers
  layer.

### Ping Pong (live)

- Your hand (or mouse) moves the paddle left/right; the ball returns
  automatically when it reaches your paddle.
- First to **7** points. The point winner serves next; the 3D table, net and
  paddles rotate so each player sees their own side near the camera.
- **Practice vs AI** is available from the menu.
- Online is host-authoritative: White simulates the ball and serves; Black
  sends paddle movement, and the host streams 20 Hz snapshots that the guest
  interpolates. Rooms, reconnect and face cameras reuse the shared layer.

### Air Hockey (live)

- Move your hand across **your half** of the 3D table; the mallet follows in
  both X and depth. Mouse movement is the fallback.
- The puck bounces off the rails, transfers mallet momentum and scores through
  the blue goal slots. First to **7**; the conceding side serves next.
- **Practice vs AI** tracks and clears the puck in its half.
- Online is host-authoritative: White simulates the puck and goals, streams
  ~22 Hz snapshots, and applies Black's mallet position. Black interpolates
  snapshots and sends its mallet.

### Badminton (live)

- Move your hand in **X and height** to meet the shuttle at the near racket
  plane. Mouse movement is the fallback.
- Full 3D shuttle physics: gravity, aerodynamic drag, net-clearance checks,
  court/out bounds and first-to-7 scoring. The conceding side serves next.
- **Practice vs AI** covers the far court.
- Online is host-authoritative: White simulates the shuttle, streams ~22 Hz
  snapshots, and applies Black's racket X/Y. Black interpolates snapshots.
  Rooms, reconnect, rematch and face cameras reuse the shared layer.

The real-time games keep the same host-authoritative model selected for the
project: one player simulates the ball/puck, the other streams hand input and
renders interpolated state.

## 📁 Project Structure

```
chess-agent/
├── app/
│   ├── api/
│   │   ├── bot-move/route.ts    # Proxies moves to Python backend
│   │   ├── coach/route.ts       # LLM coach route handler (Groq / LM Studio)
│   │   ├── transcribe/route.ts  # Voice → text (local or cloud STT)
│   │   └── tts/route.ts         # Server-side Burmese text-to-speech
│   ├── layout.tsx               # Root layout (fonts, metadata, theme)
│   └── page.tsx                 # SPA — all game UI and logic
├── backend/
│   ├── main.py                  # FastAPI app — Stockfish bridge + transcription
│   ├── prolog_reasoning.py      # FEN → grounded Prolog facts + move tags
│   ├── requirements.txt         # Python dependencies
│   ├── stockfish                # Precompiled macOS binary
│   ├── models/                  # CTranslate2 Whisper model (local STT)
│   └── venv/                    # Python virtual environment
├── components/
│   ├── EvalBar.tsx              # Vertical engine evaluation bar
│   ├── GameInfo.tsx             # Move history + captures + opening name
│   ├── LogicianPanel.tsx        # Prolog-derived advice UI
│   ├── Simulation3D.tsx         # Three.js 3D board (theme-aware)
│   └── SpeechTab.tsx            # Voice move UI (provider selector)
├── hooks/
│   ├── useEmotionDetection.ts   # Webcam + face-api emotion subsystem
│   └── useSidebarPreferences.ts # Persisted controller layout
├── lib/
│   ├── openings.ts              # Opening book (longest-prefix name lookup)
│   └── speechParser.ts          # Burmese/English move parsing + resolution
├── prolog/
│   └── ai_system.pl             # Prolog KB: emotion profiles + chess reasoning
├── scripts/
│   └── convert_burmese_to_ct2.py  # Model conversion for local STT
├── public/
│   └── models/                  # face-api.js model weights
├── .env.local                   # Environment variables (create from table above)
├── package.json
├── tsconfig.json
└── next.config.ts
```

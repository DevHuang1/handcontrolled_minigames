"""
Sentio is an emotion-adaptive chess AI. This file is the backend — the bridge
between the Next.js frontend and the Stockfish chess engine.

When the frontend sends a POST /api/bot-move with a FEN and an emotion string,
this module resolves the emotion to a strength profile. Each emotion maps to
three parameters: depth (search depth in plies, 1-10), Skill Level (Stockfish's
internal skill parameter, 0-20, which introduces intentional blunders at low
values), and UCI_Elo (ELO strength, 1320-3190, enforced via Stockfish's
ELO-limiting mechanism). Stressed players get depth=1, skill=1, ELO=1320 —
a very weak opponent. Confident players get depth=10, skill=20, ELO=3190 —
near-maximum strength.

Once the profile is determined, the module acquires a Stockfish instance from
a small persistent pool (size configurable via STOCKFISH_POOL_SIZE) and fully
reconfigures it for the request — set_depth, update_engine_parameters, and
set_fen_position reset all search state, so no state leaks between moves.
Stockfish is configured with the profile parameters plus the configurable
Threads/Hash budget. The FEN is validated
(using set_fen_position as the source of truth, since is_fen_valid can be
unreliable in certain positions), and a single search is run. Stockfish
performs its search using a negamax framework with alpha-beta pruning,
iterative deepening, and transposition tables — the same algorithm that makes
it the strongest open-source chess engine in the world, now constrained to
match the player's emotional state.

The response includes the best move in UCI notation and the resolved engine
profile for the frontend to display.
"""

import asyncio
import gc
import glob
import importlib.util
import os
import platform
import queue
import re
import shutil
import stat
import time
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.request
from typing import Dict

from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from stockfish import Stockfish

from multiplayer import router as multiplayer_router
from prolog_reasoning import (
    FACTOR_ORDER,
    PROLOG_DYNAMIC_PREDICATES,
    THREAT_SEVERITY_ORDER,
    build_prolog_facts,
    suggested_move,
)
from swipl_runtime import ensure_swipl_runtime

app = FastAPI()

# Lock CORS down to known frontend origins; override with a comma-separated
# BACKEND_CORS_ORIGINS env var when deploying.
_cors_origins = [
    origin.strip()
    for origin in os.environ.get(
        "BACKEND_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Human-vs-human 3D arena: rooms, authoritative move validation and WebRTC
# signalling. The room registry is in-memory, so uvicorn must run one worker.
app.include_router(multiplayer_router)

STOCKFISH_VERSION = "sf_18"
STOCKFISH_DOWNLOAD_URL_BY_ARCH = {
    "x86_64": f"https://github.com/official-stockfish/Stockfish/releases/download/{STOCKFISH_VERSION}/stockfish-ubuntu-x86-64-avx2.tar",
    "aarch64": f"https://github.com/official-stockfish/Stockfish/releases/download/{STOCKFISH_VERSION}/stockfish-android-armv8.tar",
    "arm64": f"https://github.com/official-stockfish/Stockfish/releases/download/{STOCKFISH_VERSION}/stockfish-android-armv8.tar",
}

STOCKFISH_LOCAL_PATH = os.path.join(os.path.dirname(__file__), "stockfish")


def _is_executable(path: str) -> bool:
    return os.path.isfile(path) and os.access(path, os.X_OK)


def _download_stockfish(target: str):  # noqa: UP
    arch = platform.machine()
    url = STOCKFISH_DOWNLOAD_URL_BY_ARCH.get(arch)
    if not url:
        print(f"[sentio] No pre-built stockfish for arch={arch}")
        return None
    tmp = f"/tmp/stockfish_{STOCKFISH_VERSION}.tar"
    try:
        print(f"[sentio] Downloading stockfish ({arch}) from {url} ...")
        urllib.request.urlretrieve(url, tmp)
        extract_dir = f"/tmp/stockfish_extract"
        shutil.rmtree(extract_dir, ignore_errors=True)
        os.makedirs(extract_dir, exist_ok=True)
        with tarfile.open(tmp, "r") as tar:
            tar.extractall(path=extract_dir)
        binaries = glob.glob(os.path.join(extract_dir, "**", "stockfish*"), recursive=True)
        if not binaries:
            print(f"[sentio] No stockfish binary found in extracted archive")
            return None
        shutil.copy2(binaries[0], target)
        st = os.stat(target)
        os.chmod(target, st.st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        os.remove(tmp)
        shutil.rmtree(extract_dir, ignore_errors=True)
        print(f"[sentio] Stockfish installed at {target}")
        return target
    except Exception as e:
        print(f"[sentio] Failed to download stockfish: {e}")
        return None


def resolve_stockfish_path() -> str:
    candidates = [
        os.environ.get("STOCKFISH_PATH"),
        STOCKFISH_LOCAL_PATH,
        shutil.which("stockfish"),
        "/usr/games/stockfish",
        "/usr/bin/stockfish",
    ]
    for c in candidates:
        if c and _is_executable(c):
            return c
    return "stockfish"


print(f"[sentio] arch={platform.machine()}")
print(f"[sentio] STOCKFISH_PATH={os.environ.get('STOCKFISH_PATH', '(not set)')}")

stockfish_path = resolve_stockfish_path()
if not _is_executable(stockfish_path):
    print(f"[sentio] Stockfish not found. Attempting auto-download...")
    if _download_stockfish(STOCKFISH_LOCAL_PATH):
        stockfish_path = STOCKFISH_LOCAL_PATH
    else:
        print(f"[sentio] Auto-download failed. Try: sudo apt install stockfish")
else:
    print(f"[sentio] Stockfish found at {stockfish_path}")


WHISPER_MODEL_DIR = os.path.join(
    os.path.dirname(__file__), "models", "whisper-small-burmese-v2-ct2"
)
# CTranslate2 only needs model.bin + the tokenizer/config files. Checking them
# up front keeps a half-converted model directory from being treated as usable
# and makes /api/transcribe fail fast instead of loading a broken model.
WHISPER_REQUIRED_FILES = ("model.bin", "config.json", "tokenizer.json")
RECORDINGS_DIR = os.path.join(os.path.dirname(__file__), "recordings")


def local_transcription_status() -> tuple[bool, str | None]:
    """Cheap, side-effect-free readiness check for local Burmese STT."""
    missing = [
        name
        for name in WHISPER_REQUIRED_FILES
        if not os.path.isfile(os.path.join(WHISPER_MODEL_DIR, name))
    ]
    if missing:
        return (
            False,
            "Local Whisper model is not converted yet "
            f"(missing {', '.join(missing)} in {WHISPER_MODEL_DIR}).",
        )
    if importlib.util.find_spec("faster_whisper") is None:
        return False, "faster-whisper is not installed in the backend environment."
    return True, None


@app.get("/health")
def health():
    """Readiness probe used by Docker/compose and the frontend.

    Deliberately cheap: it reports configuration state without starting
    Stockfish, loading Whisper, or touching the Prolog engine.
    """
    stt_available, stt_detail = local_transcription_status()
    return {
        "status": "ok",
        "stockfish": _is_executable(stockfish_path),
        "transcription": {
            "available": stt_available,
            "detail": stt_detail,
        },
    }


_stt_ready, _stt_reason = local_transcription_status()
print(
    "[sentio] local Burmese STT: "
    + ("ready" if _stt_ready else f"unavailable — {_stt_reason}")
)


WHISPER_INITIAL_PROMPT = (
    "မြင်း f3 ကို။ နိုင် e4 ကို။ ဘုရင် e1 ကနေ e2။ မိဖုရား d5 ဖမ်း။ "
    "ဆင် c4။ ကျီ a1။ လှေ h8 ဖမ်း။ O-O။ O-O-O။ "
    "အာ့ သုံး။ အီး လေး။ ဒီ ငါး။ အိတ် ရှစ်။ "
    "ဒီအခြေအနေမှာ ဘယ်လိုရွှေ့သင့်လဲ။"
)
ENGLISH_WHISPER_INITIAL_PROMPT = (
    "Chess move commands: knight f3, pawn e4, bishop c4, rook a1, queen d5, "
    "king e1 to e2, castle kingside O-O, O-O-O, takes, captures. "
    "Burmese phonetics: myin eff three go, nai ee four go, ba-yin ee one "
    "ga-nay ee two, mi-ba-ya dee five phan, kyi, sin."
)
ALLOWED_AUDIO_EXTENSIONS = {".webm", ".wav", ".mp4", ".m4a", ".ogg", ".oga", ".flac", ".mp3"}
CHESS_NOTATION_RE = re.compile(r"^[O0-8a-hKQRBNx+#=\s-]+$", re.IGNORECASE)
CASTLE_ONLY_RE = re.compile(r"^(?:O[\s-]*O(?:[\s-]*O)?|0[\s-]*0(?:[\s-]*0)?)$", re.IGNORECASE)
MYANMAR_SCRIPT_RE = re.compile(r"[\u1000-\u109f\uAA60-\uAA7F\uA9E0-\uA9FF]")
MYANMAR_BASE_RE = re.compile(r"[\u1000-\u102A\u103F-\u1049\u1050-\u1055]")
MYANMAR_COMBINING_RE = re.compile(r"[\u102B-\u103E\u1056-\u1059]")
RUNAWAY_COMBINING_RE = re.compile(r"[\u102B-\u103E]{6,}")
IMPOSSIBLE_REPEAT_MARK_RE = re.compile(r"([\u103A\u1038\u1037\u1039])\1+")


def has_chess_notation_only(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    if CASTLE_ONLY_RE.match(t):
        return True
    return len(t) <= 12 and bool(CHESS_NOTATION_RE.match(t)) and bool(re.search(r"[a-h]", t))


def looks_like_burmese(text: str) -> bool:
    """True when a ``language=my`` transcription plausibly contains clean Burmese.

    The fine-tuned Whisper model can hallucinate replacement-character soup,
    runaway combining-mark diacritic soup, repetition loops, or a non-Burmese
    script (Thai, Devanagari) with HTTP 200. Rejecting those lets callers fall
    through cleanly to a working tier instead of surfacing garbage.
    """
    t = (text or "").strip()
    if not t:
        return False
    replacement_count = len(re.findall(r"\ufffd", t))
    if replacement_count > 4 or replacement_count / len(t) > 0.1:
        return False
    tokens = t.split()
    if len(tokens) >= 4:
        run = 1
        for idx in range(1, len(tokens)):
            if tokens[idx] == tokens[idx - 1]:
                run += 1
                if run >= 4:
                    return False
            else:
                run = 1
    myanmar_chars = MYANMAR_SCRIPT_RE.findall(t)
    if myanmar_chars:
        if IMPOSSIBLE_REPEAT_MARK_RE.search(t) or RUNAWAY_COMBINING_RE.search(t):
            return False
        base_count = len(MYANMAR_BASE_RE.findall(t))
        combining_count = len(MYANMAR_COMBINING_RE.findall(t))
        if len(myanmar_chars) >= 4 and base_count == 0:
            return False
        if len(myanmar_chars) >= 6 and combining_count / len(myanmar_chars) > 0.65:
            return False
        return True
    return len(t) <= 3 or has_chess_notation_only(t)


_transcribe_model = None
_transcribe_model_lock = threading.Lock()
_transcribe_last_used = 0.0
_transcribe_idle_timer: threading.Timer | None = None

# A small CTranslate2 model still holds hundreds of megabytes of weights once
# loaded. Voice moves are bursty, so release the model when it has been idle
# for a few minutes; the next request reloads it. Set to 0 to keep it warm.
TRANSCRIBE_IDLE_UNLOAD_SECONDS = max(
    0, int(os.environ.get("WHISPER_IDLE_UNLOAD_SECONDS", "300"))
)


def _touch_transcribe_model() -> None:
    global _transcribe_last_used
    _transcribe_last_used = time.monotonic()


def _schedule_transcribe_unload(delay: float) -> None:
    global _transcribe_idle_timer
    if TRANSCRIBE_IDLE_UNLOAD_SECONDS <= 0:
        return
    timer = threading.Timer(
        max(0.5, delay), _unload_idle_transcribe_model
    )
    timer.daemon = True
    with _transcribe_model_lock:
        previous = _transcribe_idle_timer
        _transcribe_idle_timer = timer
    if previous is not None:
        previous.cancel()
    timer.start()


def _unload_idle_transcribe_model() -> None:
    global _transcribe_model, _transcribe_idle_timer
    with _transcribe_model_lock:
        _transcribe_idle_timer = None
        if _transcribe_model is None:
            return
        idle_for = time.monotonic() - _transcribe_last_used
        if idle_for < TRANSCRIBE_IDLE_UNLOAD_SECONDS:
            delay = max(0.5, TRANSCRIBE_IDLE_UNLOAD_SECONDS - idle_for)
        else:
            _transcribe_model = None
            delay = 0.0
    if delay:
        _schedule_transcribe_unload(delay)
        return
    print("[sentio] Unloaded idle Whisper model to free RAM.")
    gc.collect()


def get_transcribe_model():
    global _transcribe_model
    loaded = False
    if _transcribe_model is None:
        with _transcribe_model_lock:
            if _transcribe_model is None:
                try:
                    from faster_whisper import WhisperModel
                except ImportError:
                    raise HTTPException(
                        status_code=503,
                        detail="faster-whisper is not installed in the backend environment.",
                    )
                available, reason = local_transcription_status()
                if not available:
                    raise HTTPException(status_code=503, detail=reason)
                print(f"[sentio] Loading local Whisper model from {WHISPER_MODEL_DIR} ...")
                _transcribe_model = WhisperModel(
                    WHISPER_MODEL_DIR, device="cpu", compute_type="int8"
                )
                loaded = True
    _touch_transcribe_model()
    if loaded:
        _schedule_transcribe_unload(TRANSCRIBE_IDLE_UNLOAD_SECONDS)
    return _transcribe_model


@app.post("/api/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    language: str = Form(""),
    prompt: str = Form(""),
):
    try:
        model = get_transcribe_model()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to load transcription model: {e}"
        )

    try:
        data = await file.read()
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read audio file.")

    print(
        f"[sentio] transcribe: filename={file.filename} "
        f"size={len(data)} language={language or '(auto)'}"
    )

    _, raw_ext = os.path.splitext((file.filename or "").lower())
    suffix = raw_ext if raw_ext in ALLOWED_AUDIO_EXTENSIONS else ".webm"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        tmp.write(data)
        tmp.close()
        # Persisting raw microphone recordings is opt-in (privacy default: off).
        if os.environ.get("SAVE_RECORDINGS") == "1":
            try:
                os.makedirs(RECORDINGS_DIR, exist_ok=True)
                import time as _time
                with open(
                    os.path.join(RECORDINGS_DIR, f"{int(_time.time())}_{file.filename or 'audio'}"),
                    "wb",
                ) as save:
                    save.write(data)
            except Exception:
                pass
        base_lang = (language or "").split("-")[0].lower() or None
        effective_prompt = (
            prompt.strip()
            or (
                WHISPER_INITIAL_PROMPT
                if base_lang == "my"
                else ENGLISH_WHISPER_INITIAL_PROMPT
            )
        )
        common_kwargs = {
            "language": base_lang,
            "initial_prompt": effective_prompt,
            "beam_size": 5,
            "temperature": 0.0,
            "condition_on_previous_text": False,
            "no_speech_threshold": 0.6,
        }
        segments_iter, _ = model.transcribe(
            tmp.name,
            vad_filter=True,
            vad_parameters={
                "threshold": 0.35,
                "min_speech_duration_ms": 100,
                "min_silence_duration_ms": 300,
                "speech_pad_ms": 350,
            },
            **common_kwargs,
        )
        segments = list(segments_iter)
        # Ultra-short chess utterances (e.g. "e4", "O-O") can be dropped by
        # Silero VAD; retry once without VAD before giving up.
        if not segments:
            segments_iter, _ = model.transcribe(
                tmp.name,
                vad_filter=False,
                **common_kwargs,
            )
            segments = list(segments_iter)
        text = " ".join(segment.text for segment in segments).strip()
        # Report unusable Burmese decodes as failure (empty text) so the
        # Next.js route proceeds to the next provider instead of receiving
        # replacement-character soup at HTTP 200.
        if base_lang == "my" and text and not looks_like_burmese(text):
            print(
                f"[sentio] transcribe result rejected (unusable Burmese "
                f"output): {text[:80]!r}"
            )
            text = ""
        print(f"[sentio] transcribe result: {text!r}")
        return {"text": text}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Transcription error: {e}")
    finally:
        _touch_transcribe_model()
        try:
            os.unlink(tmp.name)
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Burmese/English text-to-speech (edge-tts bridge)
#
# Azure Speech ships the best Burmese neural voices (my-MM-NilarNeural /
# my-MM-ThihaNeural), but requires a paid Azure subscription that is
# unavailable in some regions. The open-source edge-tts package reaches the
# same voices through Microsoft Edge's speech endpoint with no account, key,
# or card, so /tts exposes them locally for the Next.js /api/tts route to use
# as a provider between Azure (when configured) and ElevenLabs.
# ---------------------------------------------------------------------------

EDGE_TTS_VOICE_MY = os.environ.get("TTS_VOICE_MY", "my-MM-NilarNeural")
EDGE_TTS_VOICE_EN = os.environ.get("TTS_VOICE_EN", "en-US-JennyNeural")
EDGE_TTS_MAX_CHARS = 2000  # Mirrors MAX_TTS_TEXT_CHARS in lib/tts.ts.
EDGE_TTS_TIMEOUT_S = 25.0  # Mirrors TTS_TIMEOUT_MS in lib/tts.ts.


class TtsRequest(BaseModel):
    text: str
    language: str = "my"


@app.post("/tts")
async def tts(request: TtsRequest):
    unavailable = None
    try:
        import edge_tts  # noqa: PLC0415
    except ImportError:
        unavailable = (
            "edge-tts is not installed in the backend environment "
            "(pip install edge-tts)."
        )
    if unavailable is not None:
        raise HTTPException(status_code=503, detail=unavailable)

    text = request.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="text must be non-empty.")
    if len(text) > EDGE_TTS_MAX_CHARS:
        raise HTTPException(
            status_code=413,
            detail=f"Text too long (max {EDGE_TTS_MAX_CHARS} characters).",
        )

    lang = request.language.strip().lower()
    voice = EDGE_TTS_VOICE_EN if lang.startswith("en") else EDGE_TTS_VOICE_MY

    async def _synthesize() -> bytes:
        communicate = edge_tts.Communicate(text, voice)
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                chunks.append(chunk["data"])
        return b"".join(chunks)

    try:
        audio = await asyncio.wait_for(_synthesize(), timeout=EDGE_TTS_TIMEOUT_S)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=502, detail="TTS synthesis timed out.")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"TTS synthesis failed: {e}")

    if not audio:
        raise HTTPException(
            status_code=502, detail="TTS provider returned empty audio."
        )
    return Response(content=audio, media_type="audio/mpeg")


# Mirrors lib/engineProfiles.ts — keep both in sync (that file is canonical).
EMOTION_STRENGTH_PROFILES: Dict[str, Dict[str, int]] = {
    "stressed": {"depth": 1, "skillLevel": 1, "elo": 1320},
    "frustrated": {"depth": 2, "skillLevel": 3, "elo": 1320},
    "calm": {"depth": 4, "skillLevel": 6, "elo": 1600},
    "neutral": {"depth": 6, "skillLevel": 10, "elo": 2000},
    "focused": {"depth": 8, "skillLevel": 15, "elo": 2600},
    "confident": {"depth": 10, "skillLevel": 20, "elo": 3190},
}
MIN_UCI_ELO = 1320
MAX_UCI_ELO = 3190


class MoveRequest(BaseModel):
    fen: str
    emotion: str = "neutral"
    # "play" (default) uses the adaptive emotion profile; "hint" always uses
    # maximum strength so hints are high quality regardless of detected emotion.
    purpose: str = "play"


HINT_PROFILE: Dict[str, int] = {"depth": 14, "skillLevel": 20, "elo": MAX_UCI_ELO}


def resolve_strength_profile(emotion: str, purpose: str = "play"):
    if purpose == "hint":
        return "hint", HINT_PROFILE.copy()
    normalized_emotion = emotion.strip().lower()
    if normalized_emotion not in EMOTION_STRENGTH_PROFILES:
        normalized_emotion = "neutral"
    profile = EMOTION_STRENGTH_PROFILES[normalized_emotion].copy()
    profile["elo"] = max(MIN_UCI_ELO, min(MAX_UCI_ELO, profile["elo"]))
    return normalized_emotion, profile


# ---------------------------------------------------------------------------
# Stockfish engine pool
#
# Spawning a fresh Stockfish process per request costs ~100-300ms of process
# startup plus UCI handshake. Instead we keep a small pool of persistent
# instances and reconfigure them per request (set_depth /
# update_engine_parameters / set_fen_position fully reset search state).
# ---------------------------------------------------------------------------

MAX_ENGINE_POOL_SIZE = max(1, int(os.environ.get("STOCKFISH_POOL_SIZE", "2")))
# Each Stockfish process carries its own hash table and threads. On a small
# VPS, one engine with one thread and a 16 MB hash is usually the right
# trade-off; raise these only when concurrent analysis needs more throughput.
STOCKFISH_THREADS = max(1, int(os.environ.get("STOCKFISH_THREADS", "1")))
STOCKFISH_HASH_MB = max(1, int(os.environ.get("STOCKFISH_HASH_MB", "16")))
_engine_pool: "queue.Queue" = queue.Queue()
_engine_pool_lock = threading.Lock()
_engine_pool_size = 0


def _spawn_engine(path: str):
    return Stockfish(
        path=path,
        depth=6,
        parameters={
            "Threads": STOCKFISH_THREADS,
            "Hash": STOCKFISH_HASH_MB,
        },
    )


def _acquire_engine(path: str, timeout: float = 15.0):
    # The wait timeout MUST stay below the frontend's 8s engine-request
    # budget (hooks/useChessGame.ts, botTimeBudgetMs) so a saturated pool
    # surfaces as a fast 503 ("All Stockfish engine instances are busy")
    # instead of a silent client-side "Engine request timed out".
    global _engine_pool_size
    try:
        return _engine_pool.get_nowait()
    except queue.Empty:
        pass
    with _engine_pool_lock:
        can_grow = _engine_pool_size < MAX_ENGINE_POOL_SIZE
        if can_grow:
            _engine_pool_size += 1
    if can_grow:
        return _spawn_engine(path)
    # Pool is at capacity — wait for another request to release its engine.
    try:
        return _engine_pool.get(timeout=timeout)
    except queue.Empty:
        raise HTTPException(
            status_code=503,
            detail="All Stockfish engine instances are busy. Try again shortly.",
        )


def _release_engine(engine) -> None:
    _engine_pool.put(engine)


def _discard_engine(engine) -> None:
    """Terminate a broken engine and free its pool slot.

    Without the size decrement the slot stays counted forever: after
    MAX_ENGINE_POOL_SIZE failed requests the pool believes it is at capacity
    while holding zero live instances, so every subsequent request blocks in
    queue.get() until timeout — which manifests on the frontend as
    "Engine request timed out".
    """
    global _engine_pool_size
    try:
        engine.send_quit_command()
    except Exception:
        pass
    with _engine_pool_lock:
        _engine_pool_size = max(0, _engine_pool_size - 1)


@app.post("/api/bot-move")
async def get_bot_move(request: MoveRequest):
    path = stockfish_path if _is_executable(stockfish_path) else resolve_stockfish_path()
    if not _is_executable(path):
        raise HTTPException(
            status_code=500,
            detail="Stockfish engine binary is missing on server. "
            "Set STOCKFISH_PATH env var, run: sudo apt install stockfish, "
            "or use Docker (docker compose up).",
        )

    emotion, profile = resolve_strength_profile(request.emotion, request.purpose)

    request_start = time.perf_counter()
    engine = None
    engine_healthy = False
    try:
        engine = _acquire_engine(path)

        # Reconfigure the pooled instance for this request. Setting Skill Level
        # alongside UCI_LimitStrength/UCI_Elo keeps the profile explicit; when
        # UCI_LimitStrength is enabled Stockfish derives strength from UCI_Elo.
        engine.set_depth(profile["depth"])
        engine.update_engine_parameters(
            {
                "Threads": STOCKFISH_THREADS,
                "Skill Level": profile["skillLevel"],
                "UCI_LimitStrength": True,
                "UCI_Elo": profile["elo"],
            }
        )

        try:
            engine.set_fen_position(request.fen)
        except ValueError:
            raise HTTPException(
                status_code=400, detail="Invalid FEN position received."
            )
        search_start = time.perf_counter()
        best_move = engine.get_best_move()
        search_time_ms = (time.perf_counter() - search_start) * 1000.0
        engine_healthy = True


        engine_profile = {
            "emotion": emotion,
            "depth": profile["depth"],
            "skillLevel": profile["skillLevel"],
            "elo": profile["elo"],
        }

        # Structured latency/identity metadata (never includes secrets). Node
        # counts and versions come straight from the live engine process.
        # raw_stockfish_output does not run a second search; it returns the UCI
        # lines captured from the get_best_move() call above.
        completed_depth = profile["depth"]
        nodes_visited = 0
        try:
            raw_lines = engine.raw_stockfish_output(engine.get_best_move)
            for line in reversed(raw_lines):
                if line.startswith("info depth"):
                    depth_m = re.search(r"depth (\d+)", line)
                    nodes_m = re.search(r"nodes (\d+)", line)
                    if depth_m:
                        completed_depth = int(depth_m.group(1))
                    if nodes_m:
                        nodes_visited = int(nodes_m.group(1))
                    break
        except Exception:
            pass  # fall back to defaults

        diagnostics = {
            "engineId": "stockfish",
            "engineName": "Stockfish",
            "engineVersion": engine.get_stockfish_major_version(),
            "algorithm": "stockfish",
            "requestedDepth": profile["depth"],
            "completedDepth": completed_depth,
            "searchTimeMs": round(search_time_ms, 2),
            "totalLatencyMs": round(
                (time.perf_counter() - request_start) * 1000.0, 2
            ),
            "nodesVisited": nodes_visited,
            "cacheHit": False,
        }

        if not best_move:
            return {
                "botMove": None,
                "status": "Checkmate or Draw",
                "engineProfile": engine_profile,
                "diagnostics": diagnostics,
            }

        return {
            "botMove": best_move,
            "engineProfile": engine_profile,
            "diagnostics": diagnostics,
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Engine evaluation error: {str(e)}")
    finally:
        # Return healthy engines to the pool; discard engines that errored so a
        # corrupted process can never be reused (and its pool slot is freed).
        if engine is not None:
            if engine_healthy:
                _release_engine(engine)
            else:
                _discard_engine(engine)


# ---------------------------------------------------------------------------
# Logician panel (Prolog)
#
# Purely additive: converts a FEN into grounded Prolog facts (material,
# attacks, pins, pawn structure, king zones, legal moves and tactical tags),
# asserts them into the knowledge base in prolog/ai_system.pl, then queries
# the position assessment, threats, prioritized advice and scored candidate
# moves. If SWI-Prolog / pyswip / python-chess are not installed, this
# endpoint reports available=false and nothing else in the app is affected.
# ---------------------------------------------------------------------------

PROLOG_KB_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "prolog", "ai_system.pl")
)

_prolog_instance = None
_prolog_lock = threading.Lock()
_prolog_unavailable_reason: str | None = None

def _prolog_availability() -> str | None:
    """Return None when Prolog reasoning is usable, else a human-readable reason."""
    global _prolog_instance, _prolog_unavailable_reason
    if _prolog_instance is not None:
        return None
    if _prolog_unavailable_reason is not None:
        return _prolog_unavailable_reason

    with _prolog_lock:
        if _prolog_instance is not None:
            return None
        ready, reason = ensure_swipl_runtime()
        if not ready:
            _prolog_unavailable_reason = reason
            return _prolog_unavailable_reason
        try:
            from pyswip import Prolog  # noqa: PLC0415
        except Exception as e:  # noqa: BLE001 - pyswip may raise ctypes/OSError
            _prolog_unavailable_reason = f"pyswip could not load SWI-Prolog: {e}"
            return _prolog_unavailable_reason
        if not os.path.isfile(PROLOG_KB_PATH):
            _prolog_unavailable_reason = (
                f"Prolog knowledge base not found at {PROLOG_KB_PATH}."
            )
            return _prolog_unavailable_reason
        try:
            prolog = Prolog()
            prolog.consult(PROLOG_KB_PATH)
            _prolog_instance = prolog
        except Exception as e:  # pragma: no cover - depends on local SWI-Prolog
            _prolog_unavailable_reason = f"Failed to load Prolog KB: {e}"
    return _prolog_unavailable_reason


class PrologAdviceRequest(BaseModel):
    fen: str


@app.post("/api/prolog-advice")
async def prolog_advice(request: PrologAdviceRequest):
    unavailable = _prolog_availability()
    if unavailable is not None:
        return {"available": False, "detail": unavailable}

    try:
        import chess  # noqa: PLC0415
    except ImportError:
        return {
            "available": False,
            "detail": "python-chess is not installed (pip install python-chess).",
        }

    try:
        board = chess.Board(request.fen)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid FEN position.")

    started = time.perf_counter()
    facts, legal_move_count = build_prolog_facts(chess, board)

    prolog = _prolog_instance
    advice_rows: list[dict] = []
    candidate_rows: list[dict] = []
    threat_rows: list[dict] = []
    factor_rows: list[dict] = []
    phase = "middlegame"
    verdict_text = "Symbolic assessment unavailable."
    plan_text = ""
    symbolic_score = 0

    with _prolog_lock:
        try:
            for functor, arity in PROLOG_DYNAMIC_PREDICATES:
                args = ",".join("_" * arity)
                list(prolog.query(f"retractall({functor}({args}))"))
            for fact in facts:
                list(prolog.query(f"assertz({fact})"))

            for solution in prolog.query("phase(Phase)", maxresult=1):
                phase = str(solution["Phase"])
            for solution in prolog.query("verdict(Text)", maxresult=1):
                verdict_text = str(solution["Text"])
            for solution in prolog.query("plan(Text)", maxresult=1):
                plan_text = str(solution["Text"])
            for solution in prolog.query("position_score(Score)", maxresult=1):
                symbolic_score = int(solution["Score"])

            for solution in prolog.query(
                "factor(Key, Value, Label, Detail)", maxresult=12
            ):
                factor_rows.append(
                    {
                        "key": str(solution["Key"]),
                        "value": int(solution["Value"]),
                        "label": str(solution["Label"]),
                        "detail": str(solution["Detail"]),
                    }
                )

            for solution in prolog.query(
                "advice(Priority, Category, Text, Evidence, From, To)",
                maxresult=48,
            ):
                from_square = str(solution["From"])
                to_square = str(solution["To"])
                advice_rows.append(
                    {
                        "priority": int(solution["Priority"]),
                        "category": str(solution["Category"]),
                        "text": str(solution["Text"]),
                        "evidence": str(solution["Evidence"]),
                        "suggestedMove": suggested_move(
                            chess, board, from_square, to_square
                        ),
                    }
                )

            for solution in prolog.query(
                "threat(Severity, Category, Text, Square)", maxresult=24
            ):
                threat_rows.append(
                    {
                        "severity": str(solution["Severity"]),
                        "category": str(solution["Category"]),
                        "text": str(solution["Text"]),
                        "square": str(solution["Square"]),
                    }
                )

            for solution in prolog.query(
                "candidate(From, To, Score, Category, Reason)", maxresult=128
            ):
                move = suggested_move(
                    chess, board, str(solution["From"]), str(solution["To"])
                )
                if move is None:
                    continue
                candidate_rows.append(
                    {
                        **move,
                        "score": int(solution["Score"]),
                        "category": str(solution["Category"]),
                        "reason": str(solution["Reason"]),
                    }
                )
        except Exception as e:  # pragma: no cover - depends on local SWI-Prolog
            return {"available": False, "detail": f"Prolog query failed: {e}"}

    # Factors in a stable display order, then de-duplicate advice/threats and
    # pick the best symbolic candidates. Everything is already validated by
    # python-chess; Prolog only supplies grounded facts and rule output.
    factor_rows.sort(
        key=lambda item: FACTOR_ORDER.index(item["key"])
        if item["key"] in FACTOR_ORDER
        else len(FACTOR_ORDER)
    )

    unique_advice: dict[tuple[int, str], dict] = {}
    for item in advice_rows:
        unique_advice.setdefault((item["priority"], item["text"]), item)
    advice_rows = sorted(
        unique_advice.values(), key=lambda item: item["priority"], reverse=True
    )[:6]

    unique_threats: dict[str, dict] = {}
    for item in threat_rows:
        unique_threats.setdefault(item["text"], item)
    threat_rows = sorted(
        unique_threats.values(),
        key=lambda item: (
            THREAT_SEVERITY_ORDER.get(item["severity"], 9),
            item["category"],
            item["text"],
        ),
    )[:6]

    unique_candidates: dict[str, dict] = {}
    for item in candidate_rows:
        previous = unique_candidates.get(item["uci"])
        if previous is None or item["score"] > previous["score"]:
            unique_candidates[item["uci"]] = item
    ranked_candidates = sorted(
        unique_candidates.values(),
        key=lambda item: (item["score"], item["uci"]),
        reverse=True,
    )
    # Only surface moves with a real symbolic hook; if a quiet position has
    # nothing above the threshold, keep a short fallback list anyway.
    meaningful_candidates = [
        item for item in ranked_candidates if item["score"] >= 20
    ]
    candidate_rows = (meaningful_candidates or ranked_candidates[:3])[:6]

    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
    return {
        "available": True,
        "assessment": {
            "phase": phase,
            "score": symbolic_score,
            "verdict": verdict_text,
            "plan": plan_text,
            "factors": factor_rows,
        },
        "advice": advice_rows,
        "candidates": candidate_rows,
        "threats": threat_rows,
        "meta": {
            "engine": "SWI-Prolog",
            "factsAsserted": len(facts),
            "legalMoves": legal_move_count,
            "elapsedMs": elapsed_ms,
        },
    }

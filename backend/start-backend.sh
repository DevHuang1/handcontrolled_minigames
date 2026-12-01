#!/bin/zsh
# Launcher for the Sentio Python backend (FastAPI + uvicorn).
#
# SWI-Prolog/pyswip setup (including the macOS app-bundle @rpath workaround)
# is handled automatically by backend/swipl_runtime.py. You can still override
# LIBSWIPL_PATH / SWI_HOME_DIR in the environment if you have a custom install.
#
# Usage: ./start-backend.sh   (serves http://127.0.0.1:8000)

cd "$(dirname "$0")" || exit 1

# The backend uses PEP 604 unions (str | None), so it needs Python >= 3.10.
# Prefer an explicit 3.13 interpreter when the default python3 is older.
PYTHON_BIN="${PYTHON_BIN:-}"
if [ -z "$PYTHON_BIN" ]; then
  if [ -n "${VIRTUAL_ENV:-}" ] && [ -x "$VIRTUAL_ENV/bin/python" ]; then
    PYTHON_BIN="$VIRTUAL_ENV/bin/python"
  elif command -v python3.13 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3.13)"
  else
    PYTHON_BIN="$(command -v python3)"
  fi
fi

if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, stockfish, pydantic, chess, websockets, multipart" >/dev/null 2>&1; then
  echo "Backend dependencies are missing for $PYTHON_BIN."
  echo "Install them with:"
  echo "  $PYTHON_BIN -m pip install -r requirements.txt"
  exit 1
fi

echo "[sentio] Backend: $("$PYTHON_BIN" --version 2>&1)"
echo "[sentio] Serving http://127.0.0.1:8000"

exec "$PYTHON_BIN" -m uvicorn main:app --host 127.0.0.1 --port 8000

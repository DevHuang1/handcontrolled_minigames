"""Load SWI-Prolog through pyswip, including the macOS app-bundle workaround.

pyswip finds ``libswipl`` inside ``SWI-Prolog.app`` but then macOS cannot
resolve the library's ``@rpath`` dependencies (``libgmp``, ``libz``) from
inside the Python process.  ``start-backend.sh`` used to export
``DYLD_LIBRARY_PATH`` for that reason, which only works when the backend is
launched through the script.

This module makes every normal launch path work (the script, ``uvicorn
main:app`` from an IDE, etc.).  When a direct import fails on macOS, it
creates a cached copy of ``libswipl`` with its ``@rpath`` dependencies
rewritten to absolute paths and points pyswip at it.  On Linux and Windows
the normal pyswip discovery is used unchanged.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path

_CACHE_VERSION = 1
_STATE: tuple[bool, str | None] | None = None
_MISSING_PYSWIP = (
    "pyswip is not installed in the backend environment "
    "(pip install pyswip python-chess)."
)
_MISSING_SWIPL = (
    "SWI-Prolog is not installed or could not be found. Install it with "
    "`brew install swi-prolog` (macOS) or `sudo apt install swi-prolog-nox` "
    "(Debian/Ubuntu), then restart the backend."
)


def _run(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, capture_output=True, text=True, check=False)


def _cache_dir() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "Sentio" / "swipl"
    return Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "sentio" / "swipl"


def _add_install(
    installs: list[tuple[Path, Path]], lib_dir: Path, home_dir: Path
) -> None:
    """Record a candidate (library directory, SWI home) pair once."""
    lib_dir = lib_dir.expanduser()
    home_dir = home_dir.expanduser()
    if not home_dir.is_dir():
        return
    pair = (lib_dir, home_dir)
    if pair not in installs:
        installs.append(pair)


def _swi_installations() -> list[tuple[Path, Path]]:
    """Best-effort list of SWI-Prolog library/resource directories."""
    installs: list[tuple[Path, Path]] = []

    home_env = os.environ.get("SWI_HOME_DIR")
    if home_env:
        home = Path(home_env)
        # .../SWI-Prolog.app/Contents/Resources/swipl -> .../Contents/Frameworks
        _add_install(installs, home.parent.parent / "Frameworks", home)
        # Homebrew/Linux layout: .../lib/swipl -> .../lib
        _add_install(installs, home.parent, home)

    swipl = shutil.which("swipl")
    if swipl:
        exe = Path(swipl).resolve()
        contents = exe.parent.parent  # .../Contents/MacOS/swipl -> .../Contents
        _add_install(installs, contents / "Frameworks", contents / "Resources" / "swipl")
        # Homebrew Cellar layout: <prefix>/bin/swipl -> <prefix>/lib
        prefix = exe.parent.parent
        _add_install(installs, prefix / "lib", prefix / "lib" / "swipl")

    app_contents = Path("/Applications/SWI-Prolog.app/Contents")
    _add_install(installs, app_contents / "Frameworks", app_contents / "Resources" / "swipl")

    for lib_dir in (
        Path("/usr/lib"),
        Path("/usr/lib/x86_64-linux-gnu"),
        Path("/usr/local/lib"),
    ):
        _add_install(installs, lib_dir, Path("/usr/lib/swi-prolog"))
        _add_install(installs, lib_dir, Path("/usr/local/lib/swipl"))

    return installs


def _find_libswipl(lib_dir: Path) -> Path | None:
    patterns = ("libswipl*.dylib", "libswipl.so", "libswipl.so.*", "libswipl.dll")
    for pattern in patterns:
        matches = sorted(lib_dir.glob(pattern))
        if matches:
            return matches[0]
    return None


def _otool_dependencies(library: Path) -> list[str]:
    result = _run(["otool", "-L", str(library)])
    if result.returncode != 0:
        return []
    dependencies: list[str] = []
    for line in result.stdout.splitlines()[1:]:
        dependency = line.strip().split(" (compatibility", 1)[0].strip()
        if dependency.startswith("@rpath/"):
            dependencies.append(dependency)
    return dependencies


def _patched_macos_library(source: Path, lib_dir: Path) -> Path | None:
    """Copy ``libswipl`` and rewrite its @rpath dependencies to absolute paths."""
    dependencies = _otool_dependencies(source)
    if not dependencies:
        # Nothing to rewrite; the original library can be loaded directly.
        return source

    changes: list[str] = []
    for dependency in dependencies:
        name = dependency.removeprefix("@rpath/")
        candidate = lib_dir / name
        if not candidate.is_file():
            candidate = source.parent / name
        if not candidate.is_file():
            return None
        changes.extend(["-change", dependency, str(candidate)])

    stat = source.stat()
    key = hashlib.sha256(
        f"{_CACHE_VERSION}:{source}:{stat.st_mtime_ns}:{stat.st_size}".encode()
    ).hexdigest()[:16]
    destination_dir = _cache_dir() / key
    destination = destination_dir / source.name
    if destination.is_file():
        return destination

    try:
        destination_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        return None

    temporary = destination_dir / f"{source.name}.tmp"
    try:
        shutil.copy2(source, temporary)
        result = _run(["install_name_tool", *changes, str(temporary)])
        if result.returncode != 0:
            temporary.unlink(missing_ok=True)
            return None
        # install_name_tool invalidates the signature; re-sign the copy ad hoc.
        _run(["codesign", "--force", "--sign", "-", str(temporary)])
        temporary.replace(destination)
    except OSError:
        temporary.unlink(missing_ok=True)
        return None
    return destination


def _prepare_macos_runtime() -> tuple[bool, str | None]:
    override = os.environ.get("LIBSWIPL_PATH")
    if override:
        library = Path(override)
        if library.is_file():
            home_env = os.environ.get("SWI_HOME_DIR")
            home = Path(home_env) if home_env else None
            if home is None or not home.is_dir():
                home = next(
                    (
                        candidate_home
                        for _lib_dir, candidate_home in _swi_installations()
                        if candidate_home.is_dir()
                    ),
                    None,
                )
            patched = _patched_macos_library(library, library.parent)
            if patched is not None and home is not None:
                os.environ["LIBSWIPL_PATH"] = str(patched)
                os.environ["SWI_HOME_DIR"] = str(home)
                return True, None

    found_library = False
    for lib_dir, home_dir in _swi_installations():
        library = _find_libswipl(lib_dir)
        if library is None:
            continue
        found_library = True
        patched = _patched_macos_library(library, lib_dir)
        if patched is None:
            continue
        os.environ["LIBSWIPL_PATH"] = str(patched)
        os.environ["SWI_HOME_DIR"] = str(home_dir)
        return True, None

    if found_library:
        return False, (
            "SWI-Prolog was found but its libraries could not be prepared for "
            "pyswip. Try reinstalling SWI-Prolog, or launch the backend with "
            "`cd backend && ./start-backend.sh`."
        )
    return False, _MISSING_SWIPL


def _clear_partial_pyswip_imports() -> None:
    for name in [name for name in sys.modules if name == "pyswip" or name.startswith("pyswip.")]:
        del sys.modules[name]


def ensure_swipl_runtime() -> tuple[bool, str | None]:
    """Return ``(True, None)`` when pyswip can load SWI-Prolog.

    The result is cached, so repeated Logician requests do not repeat the
    library discovery/patching work.  A readable setup reason is returned when
    Prolog cannot be loaded.
    """
    global _STATE
    if _STATE is not None:
        return _STATE

    try:
        import pyswip  # noqa: F401  # Importing loads libswipl.
    except ModuleNotFoundError as error:
        if (error.name or "").split(".")[0] == "pyswip":
            _STATE = (False, _MISSING_PYSWIP)
        else:
            _STATE = (False, f"pyswip could not be imported: {error}")
        return _STATE
    except Exception as first_error:  # noqa: BLE001 - OSError from ctypes/dlopen
        if sys.platform == "darwin":
            prepared, reason = _prepare_macos_runtime()
            if prepared:
                _clear_partial_pyswip_imports()
                try:
                    import pyswip  # noqa: F401
                except Exception as second_error:  # noqa: BLE001
                    _STATE = (
                        False,
                        "SWI-Prolog was found but pyswip could not load it: "
                        f"{second_error}",
                    )
                    return _STATE
                _STATE = (True, None)
                return _STATE
            _STATE = (False, reason)
            return _STATE
        _STATE = (False, f"pyswip could not load SWI-Prolog: {first_error}")
        return _STATE
    else:
        _STATE = (True, None)
        return _STATE

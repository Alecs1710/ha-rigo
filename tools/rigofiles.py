"""Where each Rigo file goes in an integration, and how files are hashed (line endings ignored, so a Windows
checkout with CRLF matches)."""

from __future__ import annotations

import hashlib
import pathlib

RIGO = pathlib.Path(__file__).resolve().parents[1] / "rigo"


def digest(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def rigo_files() -> list[str]:
    """Rigo files, relative to rigo/ (the manifest itself excluded)."""
    return sorted(p.relative_to(RIGO).as_posix() for p in RIGO.rglob("*") if p.is_file() and p.name != "MANIFEST.json" and p.suffix != ".pyc")


def destination(integration: pathlib.Path, domain: str, rel: str) -> pathlib.Path:
    """js/* → custom_components/<domain>/frontend/rigo/js/*, py/rigo.py → custom_components/<domain>/rigo.py,
    MANIFEST.json → custom_components/<domain>/frontend/rigo/MANIFEST.json."""
    package = integration / "custom_components" / domain
    if rel.startswith("py/"):
        return package / rel[3:]
    return package / "frontend" / "rigo" / rel

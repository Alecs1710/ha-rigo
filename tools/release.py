"""Prepare a Rigo release: python tools/release.py 1.0.0

Sets the version in every ?v= of Rigo's own imports and writes rigo/MANIFEST.json (version + SHA-256 of each file).
Then commit, and tag the commit v<version>."""

from __future__ import annotations

import json
import re
import sys

from rigofiles import RIGO, digest, rigo_files

version = sys.argv[1] if len(sys.argv) > 1 else ""
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    sys.exit("usage: python tools/release.py X.Y.Z")
for path in (RIGO / "js").glob("*.js"):
    text = path.read_text(encoding="utf-8")
    new = re.sub(r'(\.js)\?v=[0-9.]+(")', rf"\1?v={version}\2", text)
    if new != text:
        path.write_text(new, encoding="utf-8", newline="\n")
manifest = {"version": version, "files": {rel: digest(RIGO / rel) for rel in rigo_files()}}
(RIGO / "MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
print(f"Rigo {version}: {len(manifest['files'])} files")

"""Copy this Rigo release into an integration: python tools/sync.py <integration repo folder> <domain>

Run it on a release (a checkout of a v* tag): it refuses if a Rigo file differs from rigo/MANIFEST.json. The panel then
imports "./rigo/js/index.js?v=<version>"; update that line to the new version."""

from __future__ import annotations

import json
import pathlib
import shutil
import sys

from rigofiles import RIGO, destination, digest, rigo_files

if len(sys.argv) != 3:
    sys.exit("usage: python tools/sync.py <integration repo folder> <domain>")
integration, domain = pathlib.Path(sys.argv[1]).resolve(), sys.argv[2]
if not (integration / "custom_components" / domain).is_dir():
    sys.exit(f"no custom_components/{domain} in {integration}")
manifest = json.loads((RIGO / "MANIFEST.json").read_text(encoding="utf-8"))
if set(manifest["files"]) != set(rigo_files()) or any(digest(RIGO / r) != h for r, h in manifest["files"].items()):
    sys.exit("rigo/ does not match rigo/MANIFEST.json: sync from a release (python tools/release.py, then tag)")
old = destination(integration, domain, "js/x").parent
if old.is_dir():
    shutil.rmtree(old)  # files a newer Rigo dropped go too
for rel in [*manifest["files"], "MANIFEST.json"]:
    target = destination(integration, domain, rel)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(RIGO / rel, target)
print(f"Rigo {manifest['version']} copied into custom_components/{domain}")

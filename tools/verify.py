"""Check a vendored Rigo copy and its panel import against a release tag."""

import argparse
import json
import pathlib
import re
import subprocess

from rigofiles import RIGO, destination, digest

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("integration", type=pathlib.Path, help="integration repository folder")
parser.add_argument("domain", help="directory under custom_components")
parser.add_argument("--tag", help="pinned Rigo tag (defaults to the copy's version)")
args = parser.parse_args()
manifest_path = destination(args.integration, args.domain, "MANIFEST.json")
if not manifest_path.is_file():
    parser.error(f"{args.domain}: no Rigo manifest")
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
tag = args.tag or f"v{manifest['version']}"
if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag):
    parser.error("expected a tag like v1.0.0")
release = json.loads(subprocess.check_output(
    ["git", "show", f"refs/tags/{tag}:rigo/MANIFEST.json"], cwd=RIGO.parent
))
if manifest != release or tag != "v" + release["version"]:
    raise SystemExit(f"{args.domain}: manifest differs from Rigo {tag}")
problems = []
for rel, expected in release["files"].items():
    path = destination(args.integration, args.domain, rel)
    if not path.is_file():
        problems.append(f"missing {rel}")
    elif digest(path) != expected:
        problems.append(f"changed {rel}")
frontend = manifest_path.parent.parent
pattern = re.compile(r"""["']\./rigo/js/index\.js([^"']*)["']""")
imports = {suffix for path in frontend.glob("*.js")
           for suffix in pattern.findall(path.read_text(encoding="utf-8"))}
if imports != {"?v=" + release["version"]}:
    problems.append(f"expected ./rigo/js/index.js?v={release['version']} in frontend/*.js")
if problems:
    raise SystemExit(f"{args.domain}: " + "; ".join(problems))
print(f"{args.domain}: Rigo {tag} ok")

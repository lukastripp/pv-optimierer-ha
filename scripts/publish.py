"""Build the installable ZIP. Only --publish creates a GitHub Release."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
COMP = ROOT / "custom_components/pv_optimizer"
REPO = "lukastripp/pv-optimierer-ha"
VERSION = json.loads((COMP / "manifest.json").read_text(encoding="utf-8"))["version"]


def run(*cmd):
    return subprocess.check_output(cmd, cwd=ROOT, text=True).strip()


def build():
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION):
        raise ValueError("Check manifest version")
    files = (ROOT / "RELEASE_FILES.txt").read_text(encoding="utf-8").splitlines()
    for entry in files:
        source = ROOT / entry
        if not source.resolve().is_relative_to(ROOT) or not source.is_file() or source.is_symlink():
            raise ValueError(entry)
    selected = {entry for entry in files if entry.startswith("custom_components/pv_optimizer/")}
    actual = {f.relative_to(ROOT).as_posix() for f in COMP.rglob("*")
              if f.is_file() and "__pycache__" not in f.parts and f.suffix in {".js", ".py", ".json", ".png"}}
    if selected != actual:
        raise ValueError(f"Check RELEASE_FILES.txt: {selected ^ actual}")
    dest = ROOT / f"PV-Optimierer-{VERSION}.zip"
    with zipfile.ZipFile(dest, "w") as archive:
        for name in sorted(selected):
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (ROOT / name).read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(dest) as archive:
        if archive.testzip() or any(archive.read(k) != (ROOT / k).read_bytes() for k in selected):
            raise ValueError("ZIP verification failed")
    print(f"{dest.name} · {len(selected)} files")
    return dest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true", help="Publish checked-out main as a release")
    args = parser.parse_args()
    asset = build()
    if not args.publish:
        return
    commit = run("git", "rev-parse", "HEAD")
    if run("git", "status", "--porcelain") or commit != run("gh", "api", f"repos/{REPO}/commits/main", "--jq", ".sha"):
        raise SystemExit("Use a clean checkout of the current main branch.")
    print(run("gh", "release", "create", "v"+VERSION, str(asset), "--repo", REPO,
              "--target", commit, "--title", "PV Optimierer "+VERSION,
              "--notes-file", "CHANGELOG.md"))


if __name__ == "__main__":
    main()

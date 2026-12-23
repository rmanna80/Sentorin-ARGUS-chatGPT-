"""Per-user installer for the offline x64 archive. No registry writes or elevation."""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BASE = Path(__file__).resolve().parent
MARKER = ".argus-install-v2"
FILES = (
    "runtime",
    "app.py",
    "Argus.html",
    "Start-Argus.cmd",
    "README.md",
    "CHECKLIST.md",
    "check_face.py",
    "NOTICE.md",
    "requirements.lock",
)


def verified(directory):
    return (
        not directory.is_symlink()
        and not directory.is_junction()
        and (directory / MARKER).read_text() == "Sentorin ARGUS desktop 0.2"
    )


def shortcut(name, target):
    script = """
    $ErrorActionPreference='Stop'
    $s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:ARGUS_SHORTCUT)
    $s.TargetPath=(Join-Path $env:ARGUS_TARGET 'Start-Argus.cmd')
    $s.WorkingDirectory=$env:ARGUS_TARGET
    $s.Save()
    """
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        check=True,
        env={**os.environ, "ARGUS_SHORTCUT": str(name), "ARGUS_TARGET": str(target)},
    )


def main():
    if sys.platform != "win32":
        raise SystemExit("Use the Windows x64 archive on Windows.")
    root = Path(os.environ["LOCALAPPDATA"]) / "Sentorin-ARGUS"
    dest = root / "Desktop"
    link = (
        Path(os.environ["APPDATA"])
        / "Microsoft/Windows/Start Menu/Programs/Sentorin ARGUS.lnk"
    )
    if dest.exists() and not verified(dest):
        raise SystemExit("Unrecognized installation directory. No changes made.")
    if "--remove" in sys.argv:
        if dest.exists():
            shutil.rmtree(dest)
            link.unlink(missing_ok=True)
        return
    root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        new = Path(tmp) / "new"
        new.mkdir()
        for name in FILES:
            src = BASE / name
            (shutil.copytree if src.is_dir() else shutil.copy2)(src, new / name)
        (new / MARKER).write_text("Sentorin ARGUS desktop 0.2")
        subprocess.run(
            [
                str(new / "runtime/python.exe"),
                "-B",
                "-c",
                "import app, webrtcvad, cv2, mediapipe, fastapi, websockets",
            ],
            cwd=new,
            check=True,
        )
        old = Path(tmp) / "previous"
        if dest.exists():
            dest.rename(old)
        try:
            new.rename(dest)
            shortcut(link, dest)
        except Exception:
            if dest.exists():
                dest.rename(new)
            if old.exists():
                old.rename(dest)
            raise


if __name__ == "__main__":
    main()

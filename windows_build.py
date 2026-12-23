"""Build on Windows or Linux with CPython 3.12. No hardware access."""

import hashlib
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from install import FILES, BASE

PYTHON = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip"
SHA = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"
BUILD = BASE / "build"
RUNTIME = BUILD / "runtime"


def runtime():
    BUILD.mkdir(exist_ok=True)
    archive = BUILD / "python.zip"
    if not archive.exists():
        urllib.request.urlretrieve(PYTHON, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise RuntimeError("Unexpected Python archive")
    if RUNTIME.exists():
        shutil.rmtree(RUNTIME)
    with zipfile.ZipFile(archive) as z:
        z.extractall(RUNTIME)
    (RUNTIME / "python312._pth").write_text(
        "python312.zip\n.\nLib/site-packages\n..\nimport site\n"
    )
    wheels = BUILD / "wheels"
    wheels.mkdir(exist_ok=True)
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--platform",
            "win_amd64",
            "--only-binary=:all:",
            "--python-version",
            "3.12",
            "-d",
            str(wheels),
            "-r",
            str(BASE / "requirements.lock"),
            "colorama==0.4.6",
        ],
        check=True,
    )
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--platform",
            "win_amd64",
            "--no-deps",
            "--only-binary=:all:",
            "--python-version",
            "3.12",
            "-d",
            str(wheels),
            "-r",
            str(BASE / "speech.lock"),
        ],
        check=True,
    )
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "wheel",
            "--no-deps",
            "-w",
            str(wheels),
            "srt==3.5.3",
        ],
        check=True,
    )
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--no-index",
            "--no-deps",
            "--platform",
            "win_amd64",
            "--python-version",
            "3.12",
            "--no-compile",
            "--target",
            str(RUNTIME / "Lib/site-packages"),
            *map(str, wheels.glob("*.whl")),
        ],
        check=True,
    )
    english = BUILD / "english.zip"
    if not english.exists():
        urllib.request.urlretrieve(
            "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip",
            english,
        )
    if (
        hashlib.sha256(english.read_bytes()).hexdigest()
        != "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498"
    ):
        raise RuntimeError("Unrecognized speech model")
    with zipfile.ZipFile(english) as z:
        z.extractall(RUNTIME)
    (RUNTIME / "vosk-model-small-en-us-0.15").rename(RUNTIME / "english")
    shutil.copyfile(BASE / "Apache-2.0.txt", RUNTIME / "english/LICENSE")
    for f in RUNTIME.rglob("direct_url.json"):
        f.unlink()


def bundle():
    target = BASE / "dist/ARGUS-0.2-Windows-x64.zip"
    target.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as z:
        for f in sorted(RUNTIME.rglob("*")):
            if f.is_file() and f.suffix != ".pyc":
                z.write(f, "ARGUS/" + f.relative_to(BUILD).as_posix())
        for name in (*FILES, "Install-Argus.cmd", "Uninstall-Argus.cmd", "install.py"):
            if name.endswith(".cmd"):
                z.writestr(
                    "ARGUS/" + name, (BASE / name).read_text().replace("\n", "\r\n")
                )
            elif name != "runtime":
                z.write(BASE / name, "ARGUS/" + name)
    with zipfile.ZipFile(target) as z:
        assert z.testzip() is None
        assert "ARGUS/runtime/python.exe" in z.namelist()
        assert (
            "ARGUS/runtime/Lib/site-packages/mediapipe/modules/face_landmark/face_landmark.tflite"
            in z.namelist()
        )
    print(target, target.stat().st_size)


if __name__ == "__main__":
    if "--repack" not in sys.argv:
        runtime()
    if "--runtime-only" not in sys.argv:
        bundle()

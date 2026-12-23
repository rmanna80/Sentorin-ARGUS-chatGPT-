"""Static cross-build checks, independent of a Windows runtime."""

from pathlib import Path
import zipfile

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from email.parser import BytesParser

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "dist/ARGUS-0.2-Windows-x64.zip"


@pytest.mark.skipif(not PACKAGE.exists(), reason="build windows_build.py first")
def test_offline_archive():
    with zipfile.ZipFile(PACKAGE) as z:
        entries = z.namelist()
        assert len(entries) == len(set(entries))
        assert not any("direct_url.json" in s or "__pycache__" in s for s in entries)
        for key in [
            "app.py",
            "Argus.html",
            "install.py",
            "Install-Argus.cmd",
            "Start-Argus.cmd",
        ]:
            data = z.read("ARGUS/" + key)
            if key.endswith(".cmd"):
                assert b"\r\n" in data
            assert data.replace(b"\r\n", b"\n") == (ROOT / key).read_bytes().replace(
                b"\r\n", b"\n"
            )
        assert z.read("ARGUS/runtime/python.exe")[:2] == b"MZ"
        assert b"Lib/site-packages" in z.read("ARGUS/runtime/python312._pth")
        assert "ARGUS/runtime/english/am/final.mdl" in entries
        meta = [
            BytesParser().parsebytes(z.read(name), headersonly=True)
            for name in entries
            if name.endswith(".dist-info/METADATA")
        ]
        versions = {canonicalize_name(m["Name"]): m["Version"] for m in meta}
        env = dict(
            sys_platform="win32",
            os_name="nt",
            platform_system="Windows",
            platform_machine="AMD64",
            python_version="3.12",
            python_full_version="3.12.10",
            extra="",
        )
        missing = []
        for m in meta:
            for line in m.get_all("Requires-Dist", []):
                req = Requirement(line)
                if req.marker and not req.marker.evaluate(env):
                    continue
                name = canonicalize_name(req.name)
                if name not in versions or not req.specifier.contains(
                    versions[name], prereleases=True
                ):
                    missing.append((m["Name"], line))
        assert missing == []

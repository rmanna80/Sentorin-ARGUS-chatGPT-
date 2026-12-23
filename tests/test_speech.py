import json
import os
import subprocess
import shutil
import pytest
import app


def test_missing_model(monkeypatch, tmp_path):
    monkeypatch.setattr(app, "model_path", lambda: tmp_path)
    with pytest.raises((ImportError, FileNotFoundError)):
        app.recognizer()


def test_local_english(monkeypatch):
    if not shutil.which("ffmpeg") or not os.getenv("ARGUS_TEST_MODEL"):
        pytest.skip("requires local English model and FFmpeg with flite")
    from pathlib import Path

    monkeypatch.setattr(app, "model_path", lambda: Path(os.environ["ARGUS_TEST_MODEL"]))
    engine = app.recognizer()
    audio = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "flite=text=one two three four five six seven eight nine:voice=slt",
            "-ar",
            "16000",
            "-f",
            "s16le",
            "-",
        ]
    )
    found = []
    audio += bytes(64000)
    for i in range(0, len(audio), 3200):
        if engine.AcceptWaveform(audio[i : i + 3200]):
            found += app.word_metrics(json.loads(engine.Result()).get("result", []))
    assert len(found) >= 4
    assert all(0 <= w["start"] <= w["end"] and "word" not in w for w in found)

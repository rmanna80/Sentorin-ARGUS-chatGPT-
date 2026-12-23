"""Single-user loopback processor. No file uploads, persistent media or access logs."""

import asyncio
import hmac
import importlib.util
import json
import math
import os
from pathlib import Path
import secrets
import subprocess
import threading
import time
import webbrowser

os.environ["OPENCV_IO_MAX_IMAGE_PIXELS"] = "1048576"
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request
from fastapi.responses import FileResponse, Response
import uvicorn

URL = "http://127.0.0.1:8765"
KEY = secrets.token_urlsafe(32)
ROOT = Path(__file__).resolve().parent
app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)
last_seen = time.monotonic()


@app.middleware("http")
async def local(request: Request, call_next):
    if (
        request.headers.get("host") != URL[7:]
        or request.headers.get("origin", URL) != URL
        or request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return Response(status_code=403)
    result = await call_next(request)
    result.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Frame-Options": "DENY",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:8765; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        }
    )
    return result


@app.get("/")
async def home():
    return FileResponse(ROOT / "Argus.html")


def authorized(headers):
    return (
        headers.get("host") == URL[7:]
        and headers.get("origin") == URL
        and hmac.compare_digest(
            headers.get("sec-websocket-protocol", "").encode(), KEY.encode()
        )
    )


@app.post("/alive")
async def alive(request: Request):
    global last_seen
    if request.headers.get("origin") != URL or not hmac.compare_digest(
        request.headers.get("authorization", "").encode(), KEY.encode()
    ):
        return Response(status_code=403)
    last_seen = time.monotonic() - (
        115 if request.headers.get("x-argus-close") == "1" else 0
    )
    return Response(status_code=204)


def geometry(points, width, height):
    def distance(a, b):
        return math.hypot(
            (points[a].x - points[b].x) * width, (points[a].y - points[b].y) * height
        )

    def ratio(a, b, c, d):
        return distance(a, b) / max(1, distance(c, d))

    span = distance(33, 263)
    roll = math.degrees(
        math.atan2(
            (points[263].y - points[33].y) * height,
            (points[263].x - points[33].x) * width,
        )
    )
    asymmetry = ratio(1, 33, 1, 263)
    if span < width * 0.10 or any(
        not (0 < points[i].x < 1 and 0 < points[i].y < 1)
        for i in (33, 263, 61, 291, 1, 159, 386)
    ):
        return {"why": "Move closer and frame entire face"}
    if abs(roll) > 30 or not 0.48 < asymmetry < 2.1:
        return {"why": "Face forward"}
    left, right = ratio(159, 145, 33, 133), ratio(386, 374, 362, 263)
    if abs(left - right) > 0.2:
        return {"why": "Check eye visibility"}
    return {
        "eye": round((left + right) / 2, 4),
        "mouth": round(ratio(13, 14, 61, 291), 4),
        "pose": round(roll, 2),
    }


def process(mesh, jpeg):
    import cv2
    import numpy as np

    if not jpeg.startswith(b"\xff\xd8") or len(jpeg) > 200000:
        return {"why": "Invalid frame"}
    try:
        frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    except cv2.error:
        frame = None
    if frame is None or max(frame.shape) > 1024:
        return {"why": "Invalid frame"}
    light = float(frame.mean())
    if not 28 < light < 235:
        return {"count": 0, "why": "Adjust lighting"}
    result = mesh.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    faces = result.multi_face_landmarks or []
    if len(faces) != 1:
        return {"count": len(faces), "why": "Multiple faces" if faces else "Face lost"}
    return {"count": 1, **geometry(faces[0].landmark, frame.shape[1], frame.shape[0])}


def face_engine():
    import mediapipe as mp

    return mp.solutions.face_mesh.FaceMesh(max_num_faces=2)


def model_path():
    bundled = ROOT / "runtime" / "english"
    if bundled.is_dir():
        return bundled
    return (
        Path(os.environ.get("LOCALAPPDATA", str(Path.home())))
        / "Sentorin-ARGUS"
        / "models"
        / "en"
    )


@app.post("/models")
async def inventory(request: Request):
    if request.headers.get("origin") != URL or not hmac.compare_digest(
        request.headers.get("authorization", "").encode(), KEY.encode()
    ):
        return Response(status_code=403)
    return {
        "face": importlib.util.find_spec("mediapipe") is not None,
        "english": importlib.util.find_spec("vosk") is not None
        and (model_path() / "am" / "final.mdl").is_file(),
    }


def recognizer():
    from vosk import Model, KaldiRecognizer, SetLogLevel

    SetLogLevel(-1)
    directory = model_path()
    if not (directory / "am" / "final.mdl").is_file():
        raise FileNotFoundError
    engine = KaldiRecognizer(Model(str(directory)), 16000)
    engine.SetWords(True)
    return engine


def word_metrics(words):
    # Discard text before returning any result to the client.
    return [
        {
            "start": w["start"],
            "end": w["end"],
            "confidence": w.get("conf"),
            "filler": w.get("word", "").lower() in ("um", "uh"),
        }
        for w in words
    ]


@app.websocket("/{kind}")
async def analyze(ws: WebSocket, kind: str):
    if not authorized(ws.headers) or kind not in ("face", "vad", "words"):
        await ws.close(code=1008)
        return
    await ws.accept(subprotocol=KEY)
    mesh = None
    try:
        if kind == "face":
            mesh = await asyncio.to_thread(face_engine)
        else:
            import webrtcvad

            vad = webrtcvad.Vad(2)
            engine = None
            if kind == "words":
                try:
                    engine = await asyncio.to_thread(recognizer)
                except Exception:
                    await ws.send_json({"missing": True})
        while True:
            packet = await ws.receive()
            if packet["type"] == "websocket.disconnect":
                break
            payload = packet.get("bytes")
            if not payload or len(payload) > 200000:
                await ws.close(code=1003)
                break
            if mesh is not None:
                if not payload.startswith(b"\xff\xd8"):
                    await ws.close(code=1003)
                    break
                answer = await asyncio.to_thread(process, mesh, payload)
            elif len(payload) == 3200:
                answer = {
                    "voice": sum(
                        vad.is_speech(payload[i : i + 640], 16000)
                        for i in range(0, 3200, 640)
                    )
                    / 5
                }
                if engine and await asyncio.to_thread(engine.AcceptWaveform, payload):
                    answer["words"] = word_metrics(
                        json.loads(engine.Result()).get("result", [])
                    )
            else:
                await ws.close(code=1003)
                break
            await ws.send_json(answer)
    except (WebSocketDisconnect, RuntimeError, OSError, ImportError, ValueError):
        pass
    finally:
        if mesh is not None:
            mesh.close()


def launch():
    url = URL + "/#" + KEY
    for env in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        edge = Path(os.environ.get(env, "/")) / "Microsoft/Edge/Application/msedge.exe"
        if edge.is_file():
            subprocess.Popen([str(edge), "--app=" + url])
            return
    webbrowser.open(url)


if __name__ == "__main__":
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=8765,
            access_log=False,
            ws_max_size=200000,
            ws_max_queue=2,
            ws_per_message_deflate=False,
        )
    )

    def lifecycle():
        while not server.started:
            time.sleep(0.1)
        launch()
        while time.monotonic() - last_seen < 120:
            time.sleep(5)
        server.should_exit = True

    threading.Thread(target=lifecycle, daemon=True).start()
    server.run()

from types import SimpleNamespace
import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
import app


def test_access():
    with TestClient(app.app, base_url=app.URL) as client:
        assert client.get("/", headers={"host": "evil.test"}).status_code == 403
        assert client.post("/alive", headers={"origin": app.URL}).status_code == 403
        assert (
            client.post(
                "/alive", headers={"origin": app.URL, "authorization": app.KEY}
            ).status_code
            == 204
        )
        for origin, token in [(app.URL, "bad"), ("https://example.com", app.KEY)]:
            with (
                pytest.raises(WebSocketDisconnect),
                client.websocket_connect(
                    "/face",
                    headers={"host": app.URL[7:], "origin": origin},
                    subprotocols=[token],
                ),
            ):
                pytest.fail()
        with client.websocket_connect(
            "/vad",
            headers={"host": app.URL[7:], "origin": app.URL},
            subprotocols=[app.KEY],
        ) as ws:
            ws.send_bytes(bytes(3200))
            assert ws.receive_json()["voice"] == 0
            ws.send_text("no")
            assert ws.receive()["code"] == 1003


def test_face_quality():
    for count in (0, 2):
        mesh = SimpleNamespace(
            process=lambda x: SimpleNamespace(multi_face_landmarks=[None] * count)
        )
        packet = cv2.imencode(".jpg", np.full((160, 120, 3), 120, np.uint8))[
            1
        ].tobytes()
        result = app.process(mesh, packet)
        assert result["count"] == count and "eye" not in result
        assert "why" in app.process(mesh, b"broken")


def test_no_transcript():
    result = app.word_metrics([dict(start=1, end=2, word="um", conf=0.9)])
    assert result == [dict(start=1, end=2, filler=True, confidence=0.9)]

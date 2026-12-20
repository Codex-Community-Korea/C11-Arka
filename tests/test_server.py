import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import server.app as api


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB", tmp_path / "scores.sqlite")
    with TestClient(api.app) as c:
        yield c
    assert not api.rooms


def hello(s, name="하나", code=None):
    s.send_json(
        {
            "type": "join" if code else "create",
            "code": code,
            "profile": {"name": name, "role": 1},
        }
    )
    return s.receive_json()


def test_health(client):
    assert client.get("/health").json()["ok"]
    index = client.get("/").text
    assert "/static/main.js?v=" in index and "__IMPORTS__" not in index
    assert client.get("/static/vendor/three.module.min.js").status_code == 200
    assert client.get("/.campus-war/규정.md").status_code == 404


def test_relay(client):
    with client.websocket_connect("/ws") as h:
        host = hello(h)["id"]
        room = h.receive_json()
        code = room["code"]
        assert len(code) == 4 and host == room["host"]
        with client.websocket_connect("/ws") as g:
            guest = hello(g, "두리", code.lower())["id"]
            assert len(g.receive_json()["players"]) == 2
            assert h.receive_json()["players"][1]["id"] == guest
            h.send_json({"type": "lock"})
            assert h.receive_json()["type"] == "locked"
            with client.websocket_connect("/ws") as newcomer:
                assert hello(newcomer, "늦음", code)["type"] == "error"
            g.send_json({"type": "state", "data": "ignored"})
            g.send_json(dict(type="input", data={"v": "1"}, **{"from": host}))
            assert h.receive_json() == {
                "type": "input",
                "from": guest,
                "data": {"v": "1"},
            }
            h.send_json({"type": "state", "data": {"round": 3}})
            assert (
                h.receive_json()
                == g.receive_json()
                == {"type": "state", "data": {"round": 3}}
            )
            h.send_json({"type": "leave"})
            assert g.receive_json()["type"] == "closed"
            with pytest.raises(WebSocketDisconnect):
                g.receive_json()


def test_invalid_rooms(client):
    with client.websocket_connect("/ws") as g:
        assert hello(g, "둘", "NOPE")["type"] == "error"
    with client.websocket_connect("/ws") as h:
        hello(h)
        code = h.receive_json()["code"]
        with client.websocket_connect("/ws") as dupe:
            assert hello(dupe, "하나", code)["type"] == "error"
        with client.websocket_connect("/ws") as g:
            hello(g, "두번째", code)
            h.receive_json()
            g.receive_json()
            g.send_json({"type": "leave"})
            assert len(h.receive_json()["players"]) == 1
    with client.websocket_connect("/ws") as w:
        assert hello(w, "<script>")["type"] == "error"


def test_scores(client):
    url = "/api/leaderboard"
    assert client.get(url).json() == []
    sample = {"name": "우리", "role": 0, "score": 5, "rounds": 1, "mode": "multi"}
    for val in [5, 90, 4]:
        assert client.post(url, json={**sample, "score": val}).is_success
    assert client.get(url, params={"mode": "multi"}).json() == [{**sample, "score": 90}]
    assert client.get(url).json() == []
    for i in range(25):
        client.post(url, json={**sample, "name": str(i), "mode": "solo", "score": i})
    rows = client.get(url).json()
    assert len(rows) == 20 and rows[0]["score"] == 24
    for error in [
        {"name": " "},
        {"role": 6},
        {"mode": "test"},
        {"score": True},
        {"rounds": 0},
        {"score": 1e9},
    ]:
        assert client.post(url, json={**sample, **error}).status_code == 422


def test_six_phone_table(client):
    from contextlib import ExitStack
    from base64 import b64decode

    with ExitStack() as stack:

        def phone():
            return stack.enter_context(
                client.websocket_connect("/ws", headers={"origin": "http://testserver"})
            )

        host = phone()
        host.send_json(
            {"type": "create", "profile": {"name": "방장", "role": 0}, "level": 2}
        )
        welcome = host.receive_json()
        assert b"<svg" in b64decode(welcome["qr"])
        room = host.receive_json()
        code = room["code"]
        assert room["level"] == 2
        host.send_json({"type": "lock"})
        assert host.receive_json()["type"] == "room"
        peers = [host]
        for i in range(1, 6):
            guest = phone()
            assert hello(guest, "친구" + str(i), code)["type"] == "welcome"
            peers.append(guest)
            rosters = [s.receive_json() for s in peers]
            assert all(msg == rosters[0] for msg in rosters)
            assert len(rosters[0]["players"]) == i + 1
        assert hello(phone(), "일곱", code)["type"] == "error"
        ids = [p["id"] for p in rosters[0]["players"]]
        swap = {"type": "swap", "a": ids[1], "b": ids[2]}
        peers[1].send_json(swap)
        peers[1].send_json({"type": "ping", "ts": 10})
        assert peers[1].receive_json()["type"] == "pong"
        host.send_json(swap)
        ids[1], ids[2] = ids[2], ids[1]
        for s in peers:
            assert [p["id"] for p in s.receive_json()["players"]] == ids
        host.send_json({"type": "lock"})
        assert [p["id"] for p in host.receive_json()["players"]] == ids
        host.send_json(swap)
        for guest in peers[1:]:
            guest.send_json({"type": "input", "data": {"kind": "play", "v": "left"}})
        inputs = [host.receive_json() for _ in range(5)]
        assert {m["from"] for m in inputs} == set(ids[1:])
        host.send_json({"type": "state", "data": {"stack": ids}})
        for s in peers:
            assert s.receive_json()["data"]["stack"] == ids
        host.send_json({"type": "leave"})
        for s in peers[1:]:
            assert s.receive_json()["type"] == "closed"


def test_android_links_and_installer(client, tmp_path, monkeypatch):
    links = client.get("/.well-known/assetlinks.json", follow_redirects=False)
    assert links.status_code == 200 and links.headers["content-type"] == "application/json"
    target = links.json()[0]["target"]
    assert target["package_name"] == "uk.ai_ve.sulgame"
    assert len(target["sha256_cert_fingerprints"][0].split(":")) == 32
    # A clean checkout can run unit tests offline, before first launch.
    if not (api.ROOT / "submissions/Sulgame-1.5.apk").is_file():
        monkeypatch.setattr(api, "ROOT", tmp_path)
        (tmp_path / "submissions").mkdir()
        (tmp_path / "submissions/Sulgame-1.5.apk").write_bytes(b"PK-test")
    apk = client.get("/download/Sulgame-1.5.apk")
    assert apk.status_code == 200 and apk.content.startswith(b"PK")
    assert "attachment" in apk.headers["content-disposition"]
    assert client.get("/download/Arka-Final.pdf").status_code == 404


def test_private_take_disabled_by_default(client):
    assert client.get("/shoot").status_code == 200
    assert client.post("/shoot", headers={"origin":"http://testserver","x-take":"x"*32}).status_code == 403
    assert client.get("/recording").status_code == 404


def test_camera_frames_require_locked_room_and_server_identity(client):
    import base64
    # This is a frame header fixture, not a photograph.
    jpg = bytes.fromhex("ffd8ffc0000b080050008001011100ffd9")
    frame = base64.b64encode(jpg).decode()
    with client.websocket_connect("/ws") as host:
        hello(host)
        code = host.receive_json()["code"]
        with client.websocket_connect("/ws") as guest:
            pid = hello(guest, "손님", code)["id"]
            host.receive_json()
            guest.receive_json()
            spoofed = {"type":"camera", "frame":frame, "from":"someone_else"}
            guest.send_json(spoofed)
            guest.send_json({"type":"ping"})
            assert guest.receive_json()["type"] == "pong"
            host.send_json({"type":"lock"})
            assert host.receive_json()["type"] == "locked"
            guest.send_json(spoofed)
            assert host.receive_json() == {"type":"camera","from":pid,"frame":frame}
            guest.send_json({"type":"camera","frame":None})
            assert host.receive_json() == {"type":"camera","from":pid,"frame":None}
            host.send_json({"type":"camera","frame":"bad-url"})
            guest.send_json({"type":"ping"})
            assert guest.receive_json()["type"] == "pong"

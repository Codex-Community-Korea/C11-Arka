"""One process owns room membership. Only clients implement game rules."""

import asyncio
import base64
import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import qrcode
from qrcode.image.svg import SvgPathImage
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from . import take
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"
DB = Path(os.getenv("MT_DB", Path.home() / ".local/share/sulgame/rank.sqlite3"))
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=STATIC))
alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
files = [p for p in sorted(STATIC.rglob("*")) if p.is_file()]
version = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()[:12]
take.install(app, STATIC, DB.parent / "takes", version)
imports = {
    "/static/"
    + str(f.relative_to(STATIC)): "/static/"
    + str(f.relative_to(STATIC))
    + "?v="
    + version
    for f in files
    if f.suffix == ".js"
}


@app.get("/")
def home():
    body = (STATIC / "index.html").read_text().replace("__VERSION__", version)
    return HTMLResponse(
        body.replace("__IMPORTS__", json.dumps({"imports": imports})),
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/.well-known/assetlinks.json")
def android_links():
    return [{
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {
            "namespace": "android_app",
            "package_name": "uk.ai_ve.sulgame",
            "sha256_cert_fingerprints": [
                "62:B4:1F:14:AB:64:C3:C1:3A:7C:93:53:05:B6:90:29:59:F3:07:B0:8A:5A:50:11:F2:51:37:38:E4:8B:A1:CA"
            ],
        },
    }]


@app.get("/download/Sulgame-1.2.apk")
@app.get("/download/Sulgame-1.3.apk")
@app.get("/download/Sulgame-1.4.apk")
@app.get("/download/Sulgame-1.5.apk")
@app.get("/download/Sulgame-1.6.apk")
def android_download(request: Request):
    apk = ROOT / "submissions" / request.url.path.rsplit("/", 1)[-1]
    return FileResponse(apk, media_type="application/vnd.android.package-archive", filename=apk.name)


@app.get("/health")
def health():
    return {"ok": True, "version": version}


class Profile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", strict=True)
    name: str = Field(
        min_length=1, max_length=10, pattern=r"^[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 _-]+$"
    )
    role: int = Field(ge=0, le=5)

    @field_validator("name")
    @classmethod
    def nonblank(cls, v):
        if not v.strip():
            raise ValueError("empty")
        return v


class Result(Profile):
    mode: Literal["solo", "multi"]
    score: int = Field(ge=-10000, le=100000)
    rounds: int = Field(ge=1, le=1000)


def database():
    DB.parent.mkdir(exist_ok=True, parents=True)
    conn = sqlite3.connect(DB, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """CREATE TABLE IF NOT EXISTS scores(
      name TEXT, role INTEGER, mode TEXT, score INTEGER, rounds INTEGER,
      PRIMARY KEY(name,mode))"""
    )
    return conn


@app.post("/api/leaderboard")
def save(score: Result):
    with closing(database()) as db, db:
        db.execute(
            """INSERT INTO scores VALUES (:name,:role,:mode,:score,:rounds)
        ON CONFLICT(name,mode) DO UPDATE SET score=excluded.score,role=excluded.role,
        rounds=excluded.rounds WHERE excluded.score>scores.score""",
            score.model_dump(),
        )
    return {"ok": True}


@app.get("/api/leaderboard")
def leaders(mode: Literal["solo", "multi"] = "solo"):
    with closing(database()) as db:
        return [
            dict(row)
            for row in db.execute(
                "SELECT * FROM scores WHERE mode=? ORDER BY score DESC, rounds, name LIMIT 20",
                (mode,),
            )
        ]


@dataclass
class Room:
    code: str
    host: str
    level: int = 1
    peers: dict = field(default_factory=dict)
    players: dict = field(default_factory=dict)
    locked: bool = False

    async def send(self, data, only=None, exclude=None):
        async def deliver(sock):
            try:
                await asyncio.wait_for(sock.send_json(data), 2)
            except (TimeoutError, RuntimeError, OSError, WebSocketDisconnect):
                await end(sock)

        await asyncio.gather(
            *(
                deliver(s)
                for key, s in list(self.peers.items())
                if key != exclude and (only is None or key == only)
            )
        )

    async def roster(self):
        await self.send(
            {
                "type": "room",
                "code": self.code,
                "host": self.host,
                "level": self.level,
                "players": list(self.players.values()),
            }
        )


rooms: dict[str, Room] = {}


async def end(ws):
    try:
        await ws.close()
    except (RuntimeError, OSError, WebSocketDisconnect):
        pass


async def reject(ws, reason):
    await ws.send_json({"type": "error", "message": reason})
    await end(ws)


def valid_preview(jpg):
    if not jpg.startswith(b"\xff\xd8") or not jpg.endswith(b"\xff\xd9"):
        return False
    i = 2
    while i + 10 < len(jpg) and jpg[i] == 255:
        marker = jpg[i + 1]
        size = int.from_bytes(jpg[i + 2:i + 4], "big")
        if size < 2 or i + 2 + size > len(jpg):
            return False
        if marker in (192, 194):
            return size >= 11 and jpg[i + 4:i + 9] == bytes([8, 0, 80, 0, 128])
        if marker not in (196, 219, 221, 254) and not 224 <= marker <= 239:
            return False
        i += 2 + size
    return False


@app.websocket("/ws")
async def relay(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and urlsplit(origin).netloc != ws.headers.get("host"):
        return await end(ws)
    await ws.accept()
    pid = secrets.token_hex(6)
    room = None
    try:
        hello = await asyncio.wait_for(ws.receive_json(), 10)
        if not isinstance(hello, dict) or hello.get("type") not in ("create", "join"):
            return await reject(ws, "방 요청을 확인해 주세요.")
        profile = Profile.model_validate(hello.get("profile"))
        if hello["type"] == "create":
            if len(rooms) >= 500:
                return await reject(ws, "잠시 후 다시 시도해 주세요.")
            while True:
                code = "".join(secrets.choice(alphabet) for _ in range(4))
                if code not in rooms:
                    break
            level = hello.get("level", 1)
            if type(level) is not int or not 0 <= level <= 2:
                return await reject(ws, "난이도를 확인해 주세요.")
            room = rooms[code] = Room(code, pid, level)
        else:
            code = str(hello.get("code", "")).upper()
            room = rooms.get(code)
            if not room:
                return await reject(ws, "방 코드를 다시 확인해 주세요.")
            if room.locked or len(room.peers) >= 6:
                return await reject(ws, "이미 시작했거나 만석인 방이에요.")
            if any(p["name"] == profile.name for p in room.players.values()):
                return await reject(ws, "같은 이름이 있어요. 다른 닉네임을 써 주세요.")
        room.peers[pid] = ws
        room.players[pid] = {"id": pid, **profile.model_dump()}
        welcome = {"type": "welcome", "id": pid}
        if pid == room.host and origin and urlsplit(origin).scheme in ("http", "https"):
            # Only the creator needs the QR. The invitation never contains a player ID.
            qr = qrcode.make(
                f"{origin}/?room={code}&level={room.level}", image_factory=SvgPathImage
            )
            welcome["qr"] = base64.b64encode(qr.to_string()).decode("ascii")
        await room.send(welcome, pid)
        await room.roster()
        stamp = time.monotonic()
        count = 0
        last_camera = 0.0
        while rooms.get(code) is room:
            msg = await ws.receive_json()
            if not isinstance(msg, dict):
                break
            now = time.monotonic()
            if now - stamp >= 1:
                stamp, count = now, 0
            count += 1
            kind = msg.get("type")
            if count > 60:
                break
            if kind == "ping":
                await room.send({"type": "pong", "ts": msg.get("ts")}, pid)
            elif pid == room.host and kind == "swap" and not room.locked:
                # Keep the host in seat one. Ignore clicks based on a stale roster.
                ids = list(room.players)
                a, b = msg.get("a"), msg.get("b")
                if (
                    a in ids[1:]
                    and b in ids[1:]
                    and abs(ids.index(a) - ids.index(b)) == 1
                ):
                    i, j = ids.index(a), ids.index(b)
                    ids[i], ids[j] = ids[j], ids[i]
                    room.players = {key: room.players[key] for key in ids}
                    await room.roster()
            elif pid == room.host and kind == "lock" and not room.locked:
                if len(room.players) < 2:
                    await room.roster()
                    continue
                room.locked = True
                await room.send(
                    {"type": "locked", "players": list(room.players.values())}, pid
                )
            elif pid == room.host and kind == "state" and room.locked:
                await room.send({"type": "state", "data": msg.get("data")})
            elif kind == "input" and pid != room.host and room.locked:
                await room.send(
                    {"type": "input", "from": pid, "data": msg.get("data")}, room.host
                )
            elif kind == "camera" and room.locked:
                # Only tiny, fixed-size canvas JPEGs. No client identity, URL,
                # sound, or persistent frame state is accepted from the sender.
                frame = msg.get("frame")
                if frame is not None:
                    if now - last_camera < 0.14 or not isinstance(frame, str) or len(frame) > 12000:
                        continue
                    last_camera = now
                    try:
                        jpg = base64.b64decode(frame, validate=True)
                    except ValueError:
                        continue
                    if not valid_preview(jpg):
                        continue
                await room.send({"type": "camera", "from": pid, "frame": frame}, exclude=pid)
            elif kind == "leave":
                break
    except (WebSocketDisconnect, OSError, RuntimeError, TimeoutError):
        pass
    except (ValueError, ValidationError, KeyError):
        await reject(ws, "입력 형식을 확인해 주세요.")
    finally:
        if room and pid in room.peers:
            room.peers.pop(pid)
            room.players.pop(pid)
            if pid == room.host:
                rooms.pop(room.code, None)
                await room.send(
                    {"type": "closed", "message": "방장이 나가서 모임이 끝났어요."}
                )
                await asyncio.gather(*(end(s) for s in list(room.peers.values())))
            elif rooms.get(room.code) is room:
                await room.roster()
        await end(ws)

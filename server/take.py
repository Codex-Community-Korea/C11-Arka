"""Optional, write-only, single-take booth. Sessions must be provisioned locally."""
import hashlib
import time
from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse


def install(app, static, root, version):
    @app.get("/shoot")
    async def shoot():
        return HTMLResponse((static / "shoot.html").read_text().replace("__VERSION__", version),
                            headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
                                     "X-Frame-Options":"DENY","X-Robots-Tag":"noindex"})

    @app.post("/shoot")
    async def upload(request: Request):
        if request.headers.get("origin") != str(request.base_url).rstrip("/") and request.headers.get("origin") != "https://" + request.headers.get("host",""):
            raise HTTPException(403)
        key = request.headers.get("x-take", "")
        folder = root / hashlib.sha256(key.encode()).hexdigest()
        if len(key) < 32 or not folder.is_dir() or time.time() > folder.stat().st_mtime + 7200:
            raise HTTPException(403)
        saved = folder / "recording"
        if saved.exists():
            raise HTTPException(409)
        if request.headers.get("x-preview") == "1":
            return {"ready":True}
        if request.headers.get("content-type","").split(";")[0] not in ("video/mp4","video/webm"):
            raise HTTPException(415)
        with NamedTemporaryFile(dir=folder) as f:
            async for chunk in request.stream():
                if f.tell() + len(chunk) > 64 * 1024 * 1024:
                    raise HTTPException(413)
                f.write(chunk)
            n = f.tell()
            f.seek(0)
            header = f.read(16)
            if n < 8192 or not (header.startswith(bytes([26,69,223,163])) or header[4:8] == b"ftyp"):
                raise HTTPException(422)
            try:
                saved.hardlink_to(Path(f.name))
            except FileExistsError:
                raise HTTPException(409)
        return {"bytes": n}

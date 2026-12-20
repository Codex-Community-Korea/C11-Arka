"""Fetch pinned game resources omitted from the Git source distribution."""

import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://sulgame.ai-ve.uk/"
MANIFEST = Path(__file__).with_name("assets.json")



def fetch(relative, expected):
    path = ROOT / relative
    if path.exists():
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"{relative} 파일이 배포본과 다릅니다. 기존 파일을 보존했습니다.")
        return
    url = BASE + ("download/" + path.name if relative.startswith("submissions/") else relative)
    if relative.startswith("submissions/"):
        url += "?v=" + expected[:12]
    request = Request(url, headers={"User-Agent": "SulgameSetup/1.5"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=45) as response:
                data = response.read(40 * 1024 * 1024)
            if hashlib.sha256(data).hexdigest() != expected:
                raise ValueError(f"{relative} 다운로드 검증 실패")
            break
        except (OSError, URLError, ValueError) as exc:
            if attempt == 2:
                raise RuntimeError(f"{relative} 준비 실패. 네트워크를 확인하고 다시 실행하세요.") from exc
            time.sleep(attempt + 1)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(path)


def prepare():
    assets = json.loads(MANIFEST.read_text(encoding="utf-8"))
    missing = sum(not (ROOT / p).is_file() for p in assets)
    if missing:
        print(f"게임 파일 {missing}개를 다운로드하고 검증합니다.", flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(fetch, assets, assets.values()))


if __name__ == "__main__":
    prepare()

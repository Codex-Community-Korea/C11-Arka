import os

import uvicorn

from .assets import prepare

if __name__ == "__main__":
    prepare()
    uvicorn.run(
        "server.app:app",
        host="127.0.0.1",
        port=int(os.getenv("PORT", "8640")),
        ws_max_size=65536,
        ws_ping_interval=15,
        ws_ping_timeout=25,
    )

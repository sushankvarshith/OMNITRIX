"""
CODEPARTNER Microservice Entrypoint (FastAPI + Uvicorn on 127.0.0.1:8743).
Auto-spawned by OMNITRIX Express gateway via /api/codepartner/ensure-running.
"""
from __future__ import annotations

import uvicorn
from fastapi import FastAPI

from codepartner.api import router
from codepartner.config import HOST, PORT

app = FastAPI(title="OMNITRIX CODEPARTNER Engine", version="1.0.0", docs_url=None, redoc_url=None)
app.include_router(router, prefix="/codepartner")

if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")

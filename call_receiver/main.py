"""
OMNITRIX AI Call Receiver FastAPI Microservice Entrypoint.
Bound to localhost (or configurable host behind TLS proxy) with redacted logging & clean lifecycle.
"""
from __future__ import annotations

import logging
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from fastapi import FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware

from call_receiver.api import get_manager, router as cr_router
from call_receiver.config import HOST, PORT
from call_receiver.services.permissions import redact_text_secrets

logger = logging.getLogger("call_receiver.main")


class SecretRedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_text_secrets(record.msg)
        return True


logging.getLogger("call_receiver").addFilter(SecretRedactingFilter())


@asynccontextmanager
async def lifespan(_app: FastAPI):
    import asyncio
    mgr = get_manager()
    mgr.start_background_worker()
    warm_task = asyncio.create_task(asyncio.to_thread(mgr.llm._get_gemini_client))
    logger.info("OMNITRIX Call Receiver backend ready on %s:%s", HOST, PORT)
    yield
    if not warm_task.done():
        warm_task.cancel()
    await mgr.stop_background_worker()
    logger.info("OMNITRIX Call Receiver backend stopped.")


app = FastAPI(
    title="OMNITRIX AI Call Receiver",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if os.getenv("CALL_RECEIVER_DISABLE_DOCS", "true").lower() == "true" else "/docs",
    redoc_url=None,
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "::1", HOST, "*"])
app.include_router(cr_router, prefix="/call-receiver")

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")

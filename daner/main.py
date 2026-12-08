"""
DANER FastAPI Backend - OMNITRIX Platform Integration
Adapted from JARVIS architecture (MIT License) for Windows + OMNITRIX.
"""
import asyncio
import json
import logging
import os
import sys
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

# Ensure d:\omnitrix is importable even when running `python daner/main.py` directly
_ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field, ConfigDict

from daner.config import (
    DANER_API_HOST, DANER_API_PORT, LLM_PROVIDER, is_provider_configured,
    MEMORY_ENABLED, PERMISSION_MODE,
)
from daner.core.executor import AgentExecutor
from daner.core.planner import TaskPlanner, needs_decomposition_heuristic
from daner.core.hardening import CircuitBreaker
from daner.memory.storage import MemoryStore
from daner.security.approvals import register_approval, get_approval, consume_approval, confirmed_scope
from daner.security.permissions import assess_tool_call, describe_tool_call, record_tool_audit
from daner.tools.registry import list_all_tools, get_tool_metadata, TOOL_METADATA, get_side_effect_free_tools
from daner.tools.browser import BROWSER_TOOLS
from daner.tools.desktop import DESKTOP_TOOLS
from daner.tools.email import EMAIL_TOOLS, email_connect, get_gmail_status, save_user_gmail_app_password
from daner.tools.files import FILE_TOOLS
from daner.tools.office import OFFICE_TOOLS
from daner.tools.productivity import PRODUCTIVITY_TOOLS
from daner.tools.shell import SHELL_TOOLS
from daner.voice.listener import bg_voice_listener

logger = logging.getLogger("daner.main")

# ── Tool registry with implementations ──
TOOL_IMPLEMENTATIONS: dict[str, Any] = {}
TOOL_IMPLEMENTATIONS.update(BROWSER_TOOLS)
TOOL_IMPLEMENTATIONS.update(DESKTOP_TOOLS)
TOOL_IMPLEMENTATIONS.update(EMAIL_TOOLS)
TOOL_IMPLEMENTATIONS.update(FILE_TOOLS)
TOOL_IMPLEMENTATIONS.update(OFFICE_TOOLS)
TOOL_IMPLEMENTATIONS.update(PRODUCTIVITY_TOOLS)
TOOL_IMPLEMENTATIONS.update(SHELL_TOOLS)
TOOL_IMPLEMENTATIONS["planner.get_status"] = lambda **kwargs: {"status": planner.get_plan_status(), "steps": (planner.active_plan or {}).get("subtasks", [])}

# Unified tool registry passed to AgentExecutor:
# tool_id -> {"name": tool_id, "description": ..., "input_schema": ..., "timeout": ..., "fn": fn}
UNIFIED_TOOLS: dict[str, dict] = {}
for tool_id, fn in TOOL_IMPLEMENTATIONS.items():
    meta = dict(TOOL_METADATA.get(tool_id, {}))
    meta["name"] = tool_id
    meta["fn"] = fn
    if tool_id in TOOL_METADATA:
        TOOL_METADATA[tool_id]["fn"] = fn
    UNIFIED_TOOLS[tool_id] = meta

# ── Global state ──
llm_provider = None
planner = TaskPlanner()
executor = None
memory = MemoryStore() if MEMORY_ENABLED else None
active_connections: dict[str, WebSocket] = {}
active_tasks: dict[str, dict] = {}
circuit_breakers: dict[str, CircuitBreaker] = {}


def _emit_event(task_id: str, event: str, data: dict):
    """Emit a real-time event to connected WebSocket clients."""
    ws = active_connections.get(task_id)
    if ws:
        try:
            asyncio.create_task(ws.send_json({"event": event, "task_id": task_id, "data": data}))
        except Exception:
            pass


# ── Pydantic models ──
class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    command: str = Field(min_length=1, max_length=20_000)
    execution_mode: str = Field(default="cloud", max_length=32)
    device_name: str = Field(default="Cloud Core", max_length=200)
    capabilities: list[str] = Field(default_factory=lambda: ["cloud-reasoning"], max_length=32)
    context_label: str = Field(default="General Command", max_length=200)


class PlanResponse(BaseModel):
    taskId: str = ""
    assistantSummary: str
    requiresApproval: bool
    proposedAction: str
    targetResource: str
    dataAccessed: str
    expectedResult: str
    riskExplanation: str
    requiredPermissions: list[str]
    selectedTools: list[str]
    steps: list[dict]


class ExecuteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    command: str = Field(min_length=1, max_length=20_000)
    task_id: str | None = None
    execution_mode: str = Field(default="cloud", max_length=32)
    agent_id: str | None = Field(default=None, max_length=128)


class ApproveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task_id: str = Field(min_length=1, max_length=128)
    approved: bool


class CancelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task_id: str = Field(min_length=1, max_length=128)


class GmailConfigRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    address: str = Field(min_length=3, max_length=254)
    app_password: str = Field(min_length=1, max_length=128)
    user_id: str = Field(default="default", min_length=1, max_length=128)


class VoiceStartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    last_spoken: str = Field(default="", max_length=2_000)


class HealthResponse(BaseModel):
    status: str
    provider: str
    provider_configured: bool
    tools_count: int
    memory_enabled: bool
    permission_mode: str


# ── Lifespan ──
@asynccontextmanager
async def lifespan(app: FastAPI):
    global llm_provider, executor
    logger.info("DANER backend starting...")
    # Initialize LLM provider lazily
    from daner.providers import build_provider
    try:
        llm_provider = build_provider()
        logger.info("LLM provider initialized: %s", llm_provider.name)
    except Exception as e:
        logger.warning("LLM provider init failed: %s. DANER will run in limited mode.", e)
        llm_provider = None

    executor = AgentExecutor(llm=llm_provider, tool_registry=UNIFIED_TOOLS, on_event=_emit_event)
    planner.llm = llm_provider
    # Pre-warm heavy SDK imports in background after port 8741 binds so startup is <2s
    warm_task = None
    if llm_provider and hasattr(llm_provider, "_ensure_client"):
        warm_task = asyncio.create_task(asyncio.to_thread(llm_provider._ensure_client))
    yield
    if warm_task and not warm_task.done():
        warm_task.cancel()
    logger.info("DANER backend shutting down...")


app = FastAPI(title="OMNITRIX DANER Backend", version="1.0.0", lifespan=lifespan, docs_url=None if os.getenv("DANER_DISABLE_DOCS", "true").lower() == "true" else "/docs", redoc_url=None)

app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", DANER_API_HOST])

@app.middleware("http")
async def require_local_client(request: Request, call_next):
    # The UI calls Express; its server-side proxy does not send a browser Origin.
    if request.headers.get("origin") or request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Use the authenticated OMNITRIX workspace."}, status_code=403)
    return await call_next(request)


# ── REST API ──
@app.get("/daner/api/health", response_model=HealthResponse)
async def health():
    return HealthResponse(
        status="ok",
        provider=LLM_PROVIDER,
        provider_configured=is_provider_configured(),
        tools_count=len(TOOL_IMPLEMENTATIONS),
        memory_enabled=MEMORY_ENABLED,
        permission_mode=PERMISSION_MODE,
    )


@app.get("/daner/api/tools")
async def list_tools():
    return {"tools": list_all_tools()}


def _command_requires_approval(command: str) -> tuple[bool, list[str]]:
    """Fast heuristic check for high-risk single commands that require approval."""
    low = command.lower()
    if any(w in low for w in ("send email", "send a mail", "send mail", "reply to", "email to")):
        return True, ["email.send"]
    if any(w in low for w in ("delete ", "remove file", "erase ")):
        return True, ["desktop.delete_file"]
    if any(w in low for w in ("shutdown", "shut down", "restart computer", "restart laptop", "reboot")):
        return True, ["desktop.power_action"]
    if any(w in low for w in ("close app", "close notepad", "close chrome", "kill ")):
        return True, ["desktop.close_app"]
    if any(w in low for w in ("run command", "run script", "execute ", "pip install", "npm install", "git clone", "create a react")):
        return True, ["shell.run"]
    return False, []


@app.post("/daner/api/plan", response_model=PlanResponse)
async def plan_command(req: PlanRequest):
    """Generate a structured execution plan for a DANER command."""
    if not llm_provider or not executor:
        raise HTTPException(status_code=503, detail="DANER backend not fully initialized.")

    task_id = f"tsk-{uuid.uuid4().hex[:12]}"
    active_tasks[task_id] = {
        "id": task_id,
        "command": req.command,
        "status": "planning",
        "execution_mode": req.execution_mode,
        "steps": [],
        "created_at": __import__("datetime").datetime.now().isoformat(),
    }

    try:
        # Fast path: only run LLM task decomposition for true multi-step sequences;
        # single-step or simple two-verb commands run directly in executor for instant response.
        heuristic = needs_decomposition_heuristic(req.command)
        plan = await planner.create_plan(req.command) if heuristic is True else None

        if plan:
            subtasks = plan["subtasks"]
            steps = []
            for st in subtasks:
                steps.append({
                    "id": f"stp-{uuid.uuid4().hex[:8]}",
                    "title": st.get("title", "Untitled step"),
                    "purpose": st.get("description", ""),
                    "tool": st.get("tool", "text.generate"),
                    "requiresApproval": bool(st.get("requires_approval", False)),
                    "canExecuteInCloud": True,
                })
            assistant_summary = plan["goal_summary"]
            requires_approval = any(s["requiresApproval"] for s in steps)
        else:
            needs_app, flagged_tools = _command_requires_approval(req.command)
            assistant_summary = f"Executing: {req.command}"
            requires_approval = needs_app
            steps = [{
                "id": f"stp-{uuid.uuid4().hex[:8]}",
                "title": "Execute directive",
                "purpose": req.command,
                "tool": flagged_tools[0] if flagged_tools else "daner.agent",
                "requiresApproval": needs_app,
                "canExecuteInCloud": True,
            }]

        required_permissions = []
        selected_tools = []
        for step in steps:
            if step["requiresApproval"]:
                tool_meta = get_tool_metadata(step["tool"])
                if tool_meta:
                    required_permissions.extend(tool_meta.get("permissions", []))
                    selected_tools.append(step["tool"])

        response = PlanResponse(
            taskId=task_id,
            assistantSummary=assistant_summary,
            requiresApproval=requires_approval,
            proposedAction=req.command,
            targetResource=req.device_name,
            dataAccessed=req.context_label,
            expectedResult=assistant_summary,
            riskExplanation="Review permissions before proceeding. Local OS actions require an authorized Runtime daemon.",
            requiredPermissions=list(set(required_permissions)),
            selectedTools=list(set(selected_tools)),
            steps=steps,
        )

        active_tasks[task_id].update({
            "status": "awaiting_approval" if requires_approval else "active",
            "plan": response.model_dump(),
            "steps": steps,
        })

        _emit_event(task_id, "planned", {"steps": steps, "requires_approval": requires_approval})
        return response

    except Exception as e:
        logger.error("Plan failed: %s", e)
        active_tasks[task_id]["status"] = "failed"
        active_tasks[task_id]["error"] = str(e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/daner/api/execute")
async def execute_command(req: ExecuteRequest):
    """Execute a DANER command (after approval if required)."""
    if not executor:
        raise HTTPException(status_code=503, detail="DANER executor not initialized.")

    task_id = req.task_id or f"tsk-{uuid.uuid4().hex[:12]}"
    task = active_tasks.get(task_id)

    if task and task.get("status") == "awaiting_approval":
        raise HTTPException(status_code=409, detail="Task requires approval before execution.")

    active_tasks[task_id] = {
        "id": task_id,
        "command": req.command,
        "status": "executing",
        "execution_mode": req.execution_mode,
        "steps": [],
        "created_at": __import__("datetime").datetime.now().isoformat(),
    }

    try:
        # Emit execution progress
        _emit_event(task_id, "executing", {"step": "understanding", "message": "Understanding request..."})
        _emit_event(task_id, "executing", {"step": "planning", "message": "Building execution plan..."})

        # Run the agentic executor with recent conversational memory
        history = memory.get_recent_messages("default", limit=6) if memory else []
        response_text, tool_calls = await executor.execute(
            user_input=req.command,
            conversation_history=history,
            tier="brain",
        )

        active_tasks[task_id].update({
            "status": "completed",
            "result": response_text,
            "tool_calls": tool_calls,
            "completed_at": __import__("datetime").datetime.now().isoformat(),
        })

        # Record in memory
        if memory:
            memory.add_message("default", "user", req.command)
            memory.add_message("default", "assistant", response_text)
            memory.add_task_record(
                user_id="default",
                command=req.command,
                status="completed",
                result=response_text,
            )

        _emit_event(task_id, "completed", {"result": response_text, "tool_calls": tool_calls})
        return {
            "task_id": task_id,
            "status": "completed",
            "result": response_text,
            "tool_calls": tool_calls,
        }

    except Exception as e:
        logger.error("Execute failed: %s", e)
        active_tasks[task_id]["status"] = "failed"
        active_tasks[task_id]["error"] = str(e)
        _emit_event(task_id, "failed", {"error": str(e)})
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/daner/api/approve")
async def approve_task(req: ApproveRequest):
    """Approve or reject a pending DANER task."""
    task = active_tasks.get(req.task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    if task.get("status") != "awaiting_approval":
        raise HTTPException(status_code=409, detail="Task is not awaiting approval.")

    if req.approved:
        task["status"] = "executing"
        register_approval(req.task_id, {"approved": True})
        _emit_event(req.task_id, "approved", {"message": "Task approved by user."})

        # Execute the task now that it's approved
        command = task["command"]
        try:
            with confirmed_scope():
                response_text, tool_calls = await executor.execute(
                    user_input=command,
                    conversation_history=[],
                    tier="brain",
                )
            task.update({
                "status": "completed",
                "result": response_text,
                "tool_calls": tool_calls,
            })
            _emit_event(req.task_id, "completed", {"result": response_text, "tool_calls": tool_calls})
            return {"task_id": req.task_id, "status": "completed", "result": response_text}
        except Exception as e:
            task["status"] = "failed"
            task["error"] = str(e)
            _emit_event(req.task_id, "failed", {"error": str(e)})
            raise HTTPException(status_code=500, detail=str(e))
    else:
        task["status"] = "cancelled"
        consume_approval(req.task_id)
        _emit_event(req.task_id, "cancelled", {"message": "Task cancelled by user."})
        return {"task_id": req.task_id, "status": "cancelled"}


@app.post("/daner/api/cancel")
async def cancel_task(req: CancelRequest):
    """Cancel a running DANER task."""
    task = active_tasks.get(req.task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    task["status"] = "cancelled"
    consume_approval(req.task_id)
    _emit_event(req.task_id, "cancelled", {"message": "Task cancelled."})
    return {"task_id": req.task_id, "status": "cancelled"}


@app.get("/daner/api/tasks/{task_id}")
async def get_task(task_id: str):
    task = active_tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    return task


@app.get("/daner/api/tasks")
async def list_tasks():
    return {"tasks": list(active_tasks.values())}


@app.get("/daner/api/memory/facts")
async def get_facts():
    if not memory:
        return {"facts": [], "error": "Memory not enabled."}
    return {"facts": memory.get_facts("default")}


@app.post("/daner/api/memory/facts")
async def add_fact(category: str, subject: str, value: str, confidence: float = 0.5):
    if not memory:
        raise HTTPException(status_code=503, detail="Memory not enabled.")
    memory.add_fact("default", category, subject, value, confidence)
    return {"success": True}


@app.delete("/daner/api/memory/facts/{subject}")
async def delete_fact(subject: str):
    if not memory:
        raise HTTPException(status_code=503, detail="Memory not enabled.")
    success = memory.delete_fact("default", subject)
    return {"success": success}


@app.get("/daner/api/memory/stats")
async def get_memory_stats():
    if not memory:
        return {"error": "Memory not enabled."}
    return memory.get_stats("default")


# ── Gmail Per-User Auth & Configuration ──
@app.get("/daner/api/gmail/status")
async def gmail_status(user_id: str = "default"):
    return get_gmail_status(user_id=user_id)


@app.post("/daner/api/gmail/configure")
async def gmail_configure(req: GmailConfigRequest):
    save_user_gmail_app_password(req.user_id, req.address, req.app_password)
    res = await email_connect(user_id=req.user_id)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error", "Gmail verification failed."))
    return res


@app.post("/daner/api/gmail/oauth")
async def gmail_oauth(user_id: str = "default"):
    res = await email_connect(user_id=user_id)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error", "Gmail OAuth failed."))
    return res


# ── Cross-Tab Background Voice Endpoints ──
async def _handle_background_voice_command(cmd: str) -> str:
    if not executor:
        return "DANER executor is not ready."
    history = memory.get_recent_messages("default", limit=6) if memory else []
    reply, _ = await executor.execute(user_input=cmd, conversation_history=history, tier="brain")
    if memory:
        memory.add_message("default", "user", cmd)
        memory.add_message("default", "assistant", reply)
        memory.add_task_record(user_id="default", command=cmd, status="completed", result=reply)
    return reply


@app.post("/daner/api/voice/start")
async def voice_start(req: VoiceStartRequest | None = None):
    if req and req.last_spoken:
        bg_voice_listener.note_spoken(req.last_spoken)
    loop = asyncio.get_running_loop()
    return bg_voice_listener.start(loop=loop, handler=_handle_background_voice_command)


@app.post("/daner/api/voice/stop")
async def voice_stop():
    return bg_voice_listener.stop()


@app.get("/daner/api/voice/status")
async def voice_status(after_seq: int = 0):
    return {
        "running": bg_voice_listener.running,
        "events": bg_voice_listener.get_events(after_id=after_seq),
    }


# ── WebSocket for real-time events ──
@app.websocket("/daner/ws/{task_id}")
async def websocket_endpoint(websocket: WebSocket, task_id: str):
    origin = websocket.headers.get("origin")
    if origin and origin != os.getenv("APP_URL", "http://localhost:3000"):
        await websocket.close(code=1008)
        return
    await websocket.accept()
    active_connections[task_id] = websocket
    try:
        # Send current task state if it exists
        task = active_tasks.get(task_id)
        if task:
            await websocket.send_json({"event": "task_state", "task_id": task_id, "data": task})

        while True:
            data = await websocket.receive_text()
            try:
                msg = json.loads(data)
                if msg.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        active_connections.pop(task_id, None)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=DANER_API_HOST, port=DANER_API_PORT)

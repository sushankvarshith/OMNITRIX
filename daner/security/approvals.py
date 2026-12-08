"""
DANER Approval System - Adapted from JARVIS (MIT License)
Server-side confirmation for high-risk tool calls.
Confirmation is granted by trusted server code (UI approval endpoint or voice loop),
never by a model-supplied flag.
"""
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

_confirmed: ContextVar[bool] = ContextVar("daner_action_confirmed", default=False)


def is_confirmed() -> bool:
    """Return whether the current task is executing under a server-granted confirmation."""
    return _confirmed.get()


@contextmanager
def confirmed_scope():
    """Grant confirmation for high-risk tool calls made within this scope.

    Only trusted server code should call this — never a path whose arguments
    the model controls.
    """
    token = _confirmed.set(True)
    try:
        yield
    finally:
        _confirmed.reset(token)


# Pending approvals: task_id -> approval details
_pending_approvals: dict[str, dict] = {}


def register_approval(task_id: str, approval: dict) -> None:
    _pending_approvals[task_id] = approval


def get_approval(task_id: str) -> dict | None:
    return _pending_approvals.get(task_id)


def consume_approval(task_id: str) -> dict | None:
    return _pending_approvals.pop(task_id, None)


def clear_approval(task_id: str) -> None:
    _pending_approvals.pop(task_id, None)
"""
Barge-in & Outbound Audio Cancellation Controller.
Cancels pending LLM/TTS generation, clears provider playback buffers, and records only actually delivered text.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field


@dataclass
class ActiveSpeechHandle:
    turn_id: str
    full_text: str
    delivered_chunks: list[str] = field(default_factory=list)
    cancel_event: asyncio.Event = field(default_factory=asyncio.Event)
    completed: bool = False

    def delivered_text(self) -> str:
        return " ".join(self.delivered_chunks).strip()


class BargeInController:
    def __init__(self) -> None:
        self._active: ActiveSpeechHandle | None = None
        self._task: asyncio.Task | None = None

    def begin_speech(self, turn_id: str, full_text: str) -> ActiveSpeechHandle:
        self.cancel_active()
        handle = ActiveSpeechHandle(turn_id=turn_id, full_text=full_text)
        self._active = handle
        return handle

    def attach_task(self, task: asyncio.Task) -> None:
        self._task = task

    @property
    def active_handle(self) -> ActiveSpeechHandle | None:
        return self._active

    def mark_chunk_delivered(self, handle: ActiveSpeechHandle, chunk: str) -> None:
        if not handle.cancel_event.is_set():
            handle.delivered_chunks.append(chunk)

    def cancel_active(self) -> ActiveSpeechHandle | None:
        handle = self._active
        if handle and not handle.completed:
            handle.cancel_event.set()
        if self._task and not self._task.done():
            self._task.cancel()
        self._active = None
        self._task = None
        return handle

"""
DANER Background Voice Listener - Cross-tab Windows mic + TTS
Runs in a daemon thread when the OMNITRIX browser tab is in the background,
allowing continuous hands-free commands even when using YouTube, Gmail, VS Code, etc.
"""
from __future__ import annotations

import asyncio
import logging
import re
import subprocess
import threading
import time
from datetime import datetime
from typing import Awaitable, Callable

logger = logging.getLogger("daner.voice.listener")


def _clean_for_speech(text: str) -> str:
    cleaned = re.sub(r"https?://\S+", "", text or "")
    cleaned = re.sub(r"[*_`#>\[\]]", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _word_set(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", (text or "").lower()))


def _is_echo(transcript: str, last_spoken: str, last_spoken_at: float) -> bool:
    if not last_spoken or (time.time() - last_spoken_at) > 15.0:
        return False
    t_words = _word_set(transcript)
    s_words = _word_set(last_spoken)
    if not t_words or not s_words:
        return False
    t_norm = " ".join(sorted(t_words))
    s_norm = " ".join(sorted(s_words))
    if t_norm in s_norm and len(t_words) <= 6:
        return True
    overlap = len(t_words & s_words) / max(1, len(t_words))
    return overlap >= 0.55


def _speak_windows_sync(text: str) -> None:
    clean = _clean_for_speech(text)
    if not clean:
        return
    try:
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()
        try:
            speaker = win32com.client.Dispatch("SAPI.SpVoice")
            # Enforce a consistent male Windows SAPI voice (never silently fall back to female Zira)
            for v in speaker.GetVoices():
                desc = str(v.GetDescription()).lower()
                if any(m in desc for m in ("david", "mark", "george", "guy", "ryan", "male")) and "zira" not in desc and "hazel" not in desc:
                    speaker.Voice = v
                    break
            speaker.Rate = 0
            speaker.Speak(clean)
            return
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        pass
    safe = clean.replace("'", "''")
    ps = (
        "Add-Type -AssemblyName System.Speech;"
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$m = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Gender -eq 'Male' } | Select-Object -First 1;"
        "if ($m) { $s.SelectVoice($m.VoiceInfo.Name) };"
        "$s.Rate = 0;"
        f"$s.Speak('{safe}');"
    )
    try:
        subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, timeout=120)
    except Exception as e:
        logger.debug("Windows TTS failed: %s", e)


class BackgroundVoiceListener:
    def __init__(self) -> None:
        self._running = False
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._handler: Callable[[str], Awaitable[str]] | None = None
        self._is_speaking = False
        self._last_spoken_text = ""
        self._last_spoken_at = 0.0
        self._events: list[dict] = []
        self._current_command = ""
        self._phase = "idle"
        self._lock = threading.Lock()

    @property
    def running(self) -> bool:
        return self._running

    def get_events(self, after_id: int = 0) -> list[dict]:
        with self._lock:
            return [e for e in self._events if e["seq"] > after_id]

    def get_status(self) -> dict:
        with self._lock:
            return {
                "running": self._running,
                "phase": self._phase,
                "current_command": self._current_command,
            }

    def note_spoken(self, text: str) -> None:
        with self._lock:
            self._last_spoken_text = text
            self._last_spoken_at = time.time()

    def start(self, loop: asyncio.AbstractEventLoop, handler: Callable[[str], Awaitable[str]]) -> dict:
        if self._running:
            return {"running": True, "already_running": True}
        try:
            import numpy  # noqa: F401
            import sounddevice  # noqa: F401
            import speech_recognition  # noqa: F401
        except ImportError as e:
            return {"running": False, "error": f"Voice packages missing: {e}"}

        self._loop = loop
        self._handler = handler
        self._running = True
        self._thread = threading.Thread(target=self._run_loop, name="daner-bg-voice", daemon=True)
        self._thread.start()
        logger.info("Background voice listener started.")
        return {"running": True}

    def stop(self) -> dict:
        self._running = False
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        self._thread = None
        with self._lock:
            self._phase = "idle"
            self._current_command = ""
        logger.info("Background voice listener stopped.")
        return {"running": False}

    def _run_loop(self) -> None:
        import numpy as np
        import sounddevice as sd
        import speech_recognition as sr

        sample_rate = 16000
        block_samples = 1600  # 100ms chunks
        recognizer = sr.Recognizer()
        seq = len(self._events)

        # Calibrate ambient noise floor briefly (300ms) with sample-rate auto-detection
        noise_samples = []
        active_sr = sample_rate
        for sr_try in (16000, 44100, 48000):
            try:
                st_test = sd.InputStream(samplerate=sr_try, channels=1, dtype="int16", blocksize=int(sr_try * 0.1))
                st_test.close()
                active_sr = sr_try
                break
            except Exception:
                continue
        block_samples = int(active_sr * 0.1)

        try:
            with sd.InputStream(samplerate=active_sr, channels=1, dtype="int16", blocksize=block_samples) as stream:
                for _ in range(3):
                    if not self._running:
                        return
                    chunk, _ = stream.read(block_samples)
                    noise_samples.append(float(np.sqrt(np.mean(chunk.astype(np.float32) ** 2))))
                # Restore DANER's previous microphone trigger behavior. The
                # experimental ambient-noise gate was too aggressive for
                # quieter voices and could prevent commands from starting.
                noise_floor = min(650.0, max(160.0, float(np.mean(noise_samples)) * 2.1))
                prev_chunk = None
                with self._lock:
                    self._phase = "listening"

                while self._running:
                    if self._is_speaking or (time.time() - self._last_spoken_at) < 0.7:
                        stream.read(block_samples)
                        prev_chunk = None
                        continue

                    chunk, _ = stream.read(block_samples)
                    rms = float(np.sqrt(np.mean(chunk.astype(np.float32) ** 2)))
                    if rms < noise_floor:
                        prev_chunk = chunk.copy()
                        continue

                    with self._lock:
                        self._phase = "capturing"
                    # Restore the previous capture length and silence rule;
                    # do not add ambient-audio rejection heuristics.
                    frames = [prev_chunk, chunk.copy()] if prev_chunk is not None else [chunk.copy()]
                    prev_chunk = None
                    silent_blocks = 0
                    for _ in range(120):
                        if not self._running or self._is_speaking:
                            break
                        c, _ = stream.read(block_samples)
                        frames.append(c.copy())
                        c_rms = float(np.sqrt(np.mean(c.astype(np.float32) ** 2)))
                        if c_rms < noise_floor * 0.78:
                            silent_blocks += 1
                            if silent_blocks >= 13:
                                break
                        else:
                            silent_blocks = 0

                    if not self._running or len(frames) < 4:
                        with self._lock:
                            self._phase = "listening"
                        continue

                    with self._lock:
                        self._phase = "transcribing"
                    pcm_bytes = np.concatenate(frames, axis=0).tobytes()
                    audio = sr.AudioData(pcm_bytes, active_sr, 2)
                    try:
                        # Keep the fallback path English-only too; do not
                        # silently change recognition language when English
                        # decoding fails.
                        transcript = recognizer.recognize_google(audio, language="en-IN").strip()
                    except sr.UnknownValueError:
                        logger.info("Background voice was not clear enough to transcribe; listening again.")
                        with self._lock:
                            self._current_command = ""
                            self._phase = "listening"
                        continue
                    except Exception as e:
                        logger.warning("Background English speech recognition failed: %s", e)
                        with self._lock:
                            self._current_command = ""
                            self._phase = "listening"
                        continue
                    with self._lock:
                        self._current_command = transcript

                    if not transcript or _is_echo(transcript, self._last_spoken_text, self._last_spoken_at):
                        with self._lock:
                            self._current_command = ""
                            self._phase = "listening"
                        continue

                    logger.info("Background voice captured: %s", transcript)
                    with self._lock:
                        self._phase = "executing"
                    if self._loop and self._handler:
                        try:
                            fut = asyncio.run_coroutine_threadsafe(self._handler(transcript), self._loop)
                            # Keep the background listener waiting for the
                            # same bounded execution window as the HTTP proxy.
                            # Timing out at 45s returned an error while the
                            # scheduled command could still complete later,
                            # making users repeat commands and risk duplicates.
                            reply = fut.result(timeout=180)
                        except Exception as e:
                            reply = f"Error executing command: {e}"

                        seq += 1
                        with self._lock:
                            self._events.append({
                                "seq": seq,
                                "command": transcript,
                                "reply": reply,
                                "timestamp": datetime.now().strftime("%I:%M:%S %p"),
                            })
                            if len(self._events) > 25:
                                self._events = self._events[-25:]
                            self._current_command = ""
                            self._phase = "speaking" if reply else "listening"

                        if self._running and reply:
                            self._is_speaking = True
                            try:
                                _speak_windows_sync(reply)
                                self.note_spoken(reply)
                            finally:
                                self._is_speaking = False
                                with self._lock:
                                    self._phase = "listening"
        except Exception as e:
            logger.error("Background voice stream stopped: %s", e)
            self._running = False
            with self._lock:
                self._phase = "error"
                self._current_command = ""


bg_voice_listener = BackgroundVoiceListener()


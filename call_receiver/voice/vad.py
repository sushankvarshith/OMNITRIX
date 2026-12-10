"""Voice Activity Detection (VAD) over 16kHz PCM16 frames."""
from __future__ import annotations

from call_receiver.telephony.media_stream import compute_pcm16_rms_normalized


class EnergyVAD:
    def __init__(self, speech_threshold: float = 0.045, silence_frames_to_end: int = 8) -> None:
        self.speech_threshold = speech_threshold
        self.silence_frames_to_end = silence_frames_to_end
        self._speaking = False
        self._silent_run = 0

    def process_frame(self, pcm16: bytes) -> dict[str, float | bool]:
        rms = compute_pcm16_rms_normalized(pcm16)
        is_speech = rms >= self.speech_threshold
        turn_ended = False
        barge_in_detected = False

        if is_speech:
            if not self._speaking:
                barge_in_detected = True
            self._speaking = True
            self._silent_run = 0
        else:
            if self._speaking:
                self._silent_run += 1
                if self._silent_run >= self.silence_frames_to_end:
                    self._speaking = False
                    self._silent_run = 0
                    turn_ended = True

        return {
            "rms": rms,
            "is_speech": is_speech,
            "in_utterance": self._speaking,
            "turn_ended": turn_ended,
            "barge_in_detected": barge_in_detected,
        }

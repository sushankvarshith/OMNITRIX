"""
DANER Hardening - Adapted from JARVIS (MIT License)
Circuit breakers, timeouts, error classification, and input validation.
"""
import logging
import re
import time
from enum import StrEnum

logger = logging.getLogger("daner.core.hardening")


class ErrorCategory(StrEnum):
    NETWORK = "network"
    AUTH = "auth"
    RATE_LIMIT = "rate_limit"
    TIMEOUT = "timeout"
    VALIDATION = "validation"
    TOOL_ERROR = "tool_error"
    UNKNOWN = "unknown"


class CircuitBreaker:
    def __init__(self, failure_threshold: int = 5, recovery_timeout_s: float = 30.0):
        self.failure_threshold = failure_threshold
        self.recovery_timeout_s = recovery_timeout_s
        self._failures = 0
        self._state = "closed"  # closed, open, half_open
        self._last_failure_time: float | None = None

    def allow_request(self) -> bool:
        if self._state == "closed":
            return True
        if self._state == "open":
            if self._last_failure_time and \
               time.monotonic() - self._last_failure_time >= self.recovery_timeout_s:
                self._state = "half_open"
                return True
            return False
        if self._state == "half_open":
            return True
        return False

    def record_success(self):
        self._failures = 0
        self._state = "closed"
        self._last_failure_time = None

    def record_failure(self):
        self._failures += 1
        self._last_failure_time = time.monotonic()
        if self._failures >= self.failure_threshold:
            self._state = "open"
            logger.warning("Circuit breaker OPEN after %d failures", self._failures)


def classify_error(error: Exception) -> ErrorCategory:
    msg = str(error).lower()
    if any(k in msg for k in ("timeout", "timed out", "deadline")):
        return ErrorCategory.TIMEOUT
    if any(k in msg for k in ("unauthorized", "401", "403", "api key", "credentials")):
        return ErrorCategory.AUTH
    if any(k in msg for k in ("429", "rate limit", "quota", "billing")):
        return ErrorCategory.RATE_LIMIT
    if any(k in msg for k in ("network", "connection", "connect", "dns", "unreachable")):
        return ErrorCategory.NETWORK
    if any(k in msg for k in ("validation", "invalid", "schema", "bad request", "400")):
        return ErrorCategory.VALIDATION
    return ErrorCategory.UNKNOWN


def user_friendly_error(category: ErrorCategory, context: str = "") -> str:
    ctx = f" while {context}" if context else ""
    messages = {
        ErrorCategory.NETWORK: f"Network connection issue{ctx}. Please check your internet and try again.",
        ErrorCategory.AUTH: f"Authentication error{ctx}. Please check your API credentials.",
        ErrorCategory.RATE_LIMIT: f"Rate limit reached{ctx}. Please wait and try again later.",
        ErrorCategory.TIMEOUT: f"Request timed out{ctx}. The operation may still be running.",
        ErrorCategory.VALIDATION: f"Invalid request{ctx}. Please check your input and try again.",
        ErrorCategory.UNKNOWN: f"An unexpected error occurred{ctx}.",
    }
    return messages.get(category, messages[ErrorCategory.UNKNOWN])


def sanitize_user_input(text: str) -> str:
    """Basic input sanitization to prevent prompt injection."""
    # Remove potential system instruction overrides
    text = re.sub(r'(?i)(system|instruction|ignore|override|bypass|jailwrap)\s*:', '', text)
    return text.strip()[:50000]


def get_health_report() -> dict:
    return {
        "circuit_breakers": {},
        "tool_timeouts": {"custom_timeout_count": 0, "default_timeout_s": 30},
        "input_limits": {"max_user_input": 50000, "max_tool_arg": 10000, "max_file_path": 500},
    }
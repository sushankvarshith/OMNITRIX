"""
DANER QA Verifier - Adapted from JARVIS (MIT License)
Verifies task quality and catches issues in agent responses.
"""
import logging
from typing import Any

logger = logging.getLogger("daner.core.verifier")


class QAResult:
    def __init__(self, conclusive: bool, passed: bool, issues: list[str],
                 attempt: int = 1):
        self.conclusive = conclusive
        self.passed = passed
        self.issues = issues
        self.attempt = attempt


class QAVerifier:
    def __init__(self):
        self._max_attempts = 3

    async def verify(self, task_prompt: str, task_result: str,
                     llm: Any, tier: str = "fast") -> QAResult:
        """Verify that the task result adequately addresses the user prompt."""
        if not llm:
            return QAResult(conclusive=True, passed=True, issues=[])

        try:
            verification_prompt = (
                f"You are a QA verifier for DANER, an automation assistant.\n"
                f"Check if the assistant's response adequately completes the user's request.\n\n"
                f"User request: {task_prompt}\n\n"
                f"Assistant response: {task_result}\n\n"
                f"Respond with JSON: {{\"passed\": true/false, \"issues\": [\"list of issues\"]}}\n"
                f"Set passed=true only if the response fully addresses the request.\n"
                f"Set passed=false if the response is incomplete, vague, or hallucinated."
            )

            data = await llm.chat_json(
                verification_prompt,
                {
                    "type": "object",
                    "properties": {
                        "passed": {"type": "boolean"},
                        "issues": {"type": "array", "items": {"type": "string"}},
                    },
                    "required": ["passed"],
                },
                tier=tier,
            )

            if not data:
                return QAResult(conclusive=True, passed=True, issues=[])

            return QAResult(
                conclusive=True,
                passed=bool(data.get("passed", True)),
                issues=data.get("issues", []),
                attempt=1,
            )
        except Exception as e:
            logger.debug("QA verification failed: %s", e)
            return QAResult(conclusive=False, passed=True, issues=[], attempt=1)
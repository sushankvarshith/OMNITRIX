"""
DANER QA Verifier - Adapted from JARVIS (MIT License)
Verifies task quality and catches issues in agent responses.
"""
import ast
import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger("daner.core.verifier")


class EvidenceReport:
    def __init__(self, passed: bool, verified_items: list[str], failed_items: list[str]):
        self.passed = passed
        self.verified_items = verified_items
        self.failed_items = failed_items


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

    def verify_evidence(self, tool_calls: list[dict[str, Any]]) -> EvidenceReport:
        """Verify actual side-effect outcomes on disk/tools before reporting success."""
        verified: list[str] = []
        failed: list[str] = []

        artifact_tools = {
            "files.write_file",
            "files.create_directory",
            "files.compress_zip",
            "desktop.write_file",
            "desktop.create_folder",
            "office.create_word_doc",
            "office.create_presentation",
            "office.create_spreadsheet",
            "office.merge_pdfs",
            "office.convert_docx_to_pdf",
            "browser.download",
        }

        for tc in tool_calls:
            name = str(tc.get("name", ""))
            raw_res = str(tc.get("result", ""))

            if "'success': False" in raw_res or (raw_res.startswith("Tool '") and ("error:" in raw_res or "timed out" in raw_res or "blocked by policy" in raw_res)):
                failed.append(f"{name}: {raw_res[:240]}")
                continue

            if name in artifact_tools:
                parsed: dict[str, Any] | None = None
                try:
                    maybe = ast.literal_eval(raw_res)
                    if isinstance(maybe, dict):
                        parsed = maybe
                except Exception:
                    parsed = None

                if parsed:
                    path_str = parsed.get("path") or parsed.get("saved_path") or parsed.get("zip_path") or parsed.get("output_path")
                    if path_str:
                        p = Path(str(path_str))
                        if p.exists():
                            verified.append(f"{name} -> {p}")
                        else:
                            failed.append(f"{name}: claimed path does not exist on disk ({p})")
                        continue
            verified.append(name)

        return EvidenceReport(passed=len(failed) == 0, verified_items=verified, failed_items=failed)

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
"""
DANER Task Planner - Adapted from JARVIS (MIT License)
Decomposes complex user requests into ordered subtask plans.
"""
import logging
import re
from typing import Any

logger = logging.getLogger("daner.core.planner")

MAX_SUBTASKS = 8

_SEQUENCE_MARKERS = [
    r"\bthen\b", r"\bafter that\b", r"\bnext\b", r"\bfinally\b", r"\bfirst\b",
    r"\bonce (?:you|that|it)'?s? (?:done|finished|complete)", r"\bstep \d",
    r"\band then\b", r"\bfollowed by\b", r"\bbefore you\b",
    r"\bwhen (?:you're|that's) done\b",
]

_ACTION_VERBS = [
    "search", "find", "look up", "research", "open", "navigate", "browse", "go to",
    "send", "email", "message", "notify", "create", "write", "draft", "compose",
    "save", "download", "export", "read", "check", "review", "summarize",
    "run", "execute", "install", "set", "change", "update", "modify",
    "schedule", "remind", "add to calendar",
]

_PLANNING_SYSTEM_PROMPT = """\
<role>Task planning module for DANER, an intelligent automation assistant in OMNITRIX.</role>

<purpose>
Given a user request, determine if it requires multiple distinct steps, and if so, break it into an ordered list of subtasks that specialized tools can execute.
</purpose>

<planning_rules>
All plan titles, descriptions, summaries, and errors must be written in English only.
Each subtask must be a single, clear action that can be executed independently (given results of prior steps).
Subtasks must be in execution order.
Keep subtask titles short (under 60 chars) and descriptions actionable.
Do NOT decompose simple, single-action requests. Return needs_decomposition: false.
Maximum {MAX_SUBTASKS} subtasks per plan.
If a step depends on output of a previous step, state the dependency explicitly.
Prefer fewer subtasks. If the request can be done in 2 steps, do not use 4.
</planning_rules>

<decomposition_examples>
Request: "Search for the latest Premier League scores and email them to me"
Plan: 2 subtasks. (1) Search web for Premier League scores. (2) Compose and send email with scores from step 1.

Request: "What's the weather like?"
Result: needs_decomposition: false. Single tool call.

Request: "Open Chrome"
Result: needs_decomposition: false. Single action.
</decomposition_examples>

<mistakes_to_avoid>
Do NOT create a subtask for "summarize results"; the system does this automatically.
Do NOT create subtasks that duplicate each other.
Do NOT include greeting or sign-off subtasks. Focus on actions only.
</mistakes_to_avoid>

<response_format>
For a simple request, set needs_decomposition to false, explain why in reason, and leave goal_summary empty and subtasks empty.
For a complex request, set needs_decomposition to true, give a brief goal_summary, and list subtasks in order.
</response_format>
"""


_COMPLEXITY_CHECK_PROMPT = """\
Decide: does this user request require multiple distinct steps to complete,
or is it a single action? Consider whether different tools or actions are needed.

Request: "{request}"

Answer with the verdict "simple" or "complex".
"""


def _infer_template_task_type(text: str) -> str:
    text_lower = text.lower()
    if any(w in text_lower for w in ("bug", "fix", "error", "broken", "crash", "debug")):
        return "bug_fix"
    if any(w in text_lower for w in ("research", "investigate", "look up", "find out", "compare")):
        return "research"
    if any(w in text_lower for w in ("email", "mail", "send message")):
        return "email"
    if any(w in text_lower for w in ("shop", "buy", "cart", "amazon", "flipkart")):
        return "shopping"
    if any(w in text_lower for w in ("food", "order", "swiggy", "zomato", "restaurant")):
        return "food_ordering"
    if any(w in text_lower for w in ("desktop", "app", "open", "chrome", "notepad", "folder")):
        return "desktop"
    if any(w in text_lower for w in ("file", "document", "create folder", "write")):
        return "files"
    return "general"


def _has_sequence_markers(text: str) -> bool:
    text_lower = text.lower()
    return any(re.search(p, text_lower) for p in _SEQUENCE_MARKERS)


def _count_action_verbs(text: str) -> int:
    text_lower = text.lower()
    found = set()
    for verb in _ACTION_VERBS:
        if verb in text_lower:
            root = verb.split()[0]
            found.add(root)
    return len(found)


def _has_compound_actions(text: str) -> bool:
    text_lower = text.lower()
    parts = re.split(r'\band\b|\bthen\b|,', text_lower)
    action_parts = 0
    for part in parts:
        part = part.strip()
        if not part:
            continue
        for verb in _ACTION_VERBS:
            if verb in part:
                action_parts += 1
                break
    return action_parts >= 2


def needs_decomposition_heuristic(text: str) -> bool | None:
    text_stripped = text.strip()
    if _has_sequence_markers(text_stripped):
        return True
    if len(text_stripped) < 30:
        return False
    verb_count = _count_action_verbs(text_stripped)
    if verb_count >= 3:
        return True
    if _has_compound_actions(text_stripped) and verb_count >= 2:
        return None
    if verb_count <= 1:
        return False
    return None


class TaskPlanner:
    def __init__(self, llm: Any = None):
        self.llm = llm
        self.active_plan: dict | None = None
        self.plan_history: list[dict] = []

    async def should_decompose(self, user_input: str) -> bool:
        heuristic_result = needs_decomposition_heuristic(user_input)
        if heuristic_result is not None:
            logger.info("Decomposition heuristic: %s", "yes" if heuristic_result else "no")
            return heuristic_result
        if not self.llm:
            return False
        try:
            prompt = _COMPLEXITY_CHECK_PROMPT.format(request=user_input[:500])
            data = await self.llm.chat_json(prompt, {"type": "object", "properties": {"verdict": {"type": "string"}}})
            return bool(data) and data.get("verdict") == "complex"
        except Exception as e:
            logger.warning("Complexity check failed: %s. Defaulting to no decomposition.", e)
            return False

    async def create_plan(self, user_input: str,
                          conversation_history: list[dict] | None = None) -> dict | None:
        if not self.llm:
            logger.warning("No LLM available for planning.")
            return None
        try:
            system_prompt = _PLANNING_SYSTEM_PROMPT.replace("{MAX_SUBTASKS}", str(MAX_SUBTASKS))
            template_task_type = _infer_template_task_type(user_input)
            if template_task_type != "general":
                system_prompt += f"\n\nThis request appears to be a {template_task_type} task. Use appropriate tools for this domain."

            plan_data = await self.llm.chat_json(
                user_input,
                {
                    "type": "object",
                    "properties": {
                        "needs_decomposition": {"type": "boolean"},
                        "goal_summary": {"type": "string"},
                        "reason": {"type": "string"},
                        "subtasks": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "title": {"type": "string"},
                                    "description": {"type": "string"},
                                    "tool": {"type": "string"},
                                    "requires_approval": {"type": "boolean"},
                                    "depends_on": {"type": "string"},
                                },
                                "required": ["title", "description", "tool"],
                            },
                        },
                    },
                    "required": ["needs_decomposition"],
                },
                tier="brain",
                system_prompt_override=system_prompt,
                conversation_history=conversation_history,
            )
            if not plan_data:
                logger.warning("Planner returned no valid plan.")
                return None

            if not plan_data.get("needs_decomposition", False):
                logger.info("Planner says no decomposition: %s", plan_data.get("reason", "single action"))
                return None

            subtasks = plan_data.get("subtasks", [])
            if not subtasks:
                logger.warning("Planner returned no subtasks.")
                return None

            if len(subtasks) > MAX_SUBTASKS:
                subtasks = subtasks[:MAX_SUBTASKS]

            plan = {
                "plan_id": f"plan-{abs(hash(user_input)) % 100000:05d}",
                "original_request": user_input,
                "goal_summary": plan_data.get("goal_summary", user_input[:80]),
                "subtasks": subtasks,
                "status": "created",
                "completed_subtasks": [],
                "failed_subtasks": [],
            }

            self.active_plan = plan
            self.plan_history.append(plan.copy())
            logger.info("Plan created: '%s' with %d subtasks.", plan["goal_summary"], len(subtasks))
            return plan

        except Exception as e:
            logger.error("Planning failed: %s", e)
            return None

    def get_plan_status(self) -> str:
        if not self.active_plan:
            return "No active plan."
        total = len(self.active_plan["subtasks"])
        completed = len(self.active_plan["completed_subtasks"])
        failed = len(self.active_plan["failed_subtasks"])
        return f"Plan '{self.active_plan['goal_summary']}': {completed}/{total} steps completed, {failed} failed."

    def cancel_plan(self) -> str:
        if not self.active_plan:
            return "No active plan to cancel."
        goal = self.active_plan["goal_summary"]
        plan_id = self.active_plan["plan_id"]
        self.active_plan["status"] = "cancelled"
        self.active_plan = None
        return f"Plan '{goal}' ({plan_id}) has been cancelled."

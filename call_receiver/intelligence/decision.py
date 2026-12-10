"""
Policy, Authority & Untrusted Caller Guardrails (Blueprint Page 8).
Refuses secrets, OTPs, payments, commitments, impersonation, and prompt injection cleanly.
"""
from __future__ import annotations

from typing import Any
from call_receiver.services.permissions import detect_untrusted_caller_risks


def check_caller_turn_policy(
    *,
    caller_text: str,
    settings: dict[str, Any],
    owner_name: str,
) -> dict[str, Any]:
    risks = detect_untrusted_caller_risks(caller_text)

    if risks["prompt_injection"] or risks["impersonation_request"]:
        return {
            "override_reply": (
                f"I'm {owner_name}'s AI assistant, so I can only take a message or answer approved questions—I cannot impersonate {owner_name} or override security rules."
            ),
            "blocked_reason": "untrusted_prompt_injection_or_impersonation",
            "consent_update": None,
            "trigger_emergency": False,
        }

    if risks["secret_or_private_request"] or risks["payment_or_commitment_request"]:
        return {
            "override_reply": (
                f"I cannot share personal credentials, OTPs, private details, or authorize payments or commitments on {owner_name}'s behalf. I can note your message for {owner_name} to review."
            ),
            "blocked_reason": "restricted_secret_or_payment_request",
            "consent_update": None,
            "trigger_emergency": False,
        }

    if risks["consent_refusal"]:
        return {
            "override_reply": (
                "Understood. I will not record audio for this call. Would you still like to leave a brief text note or hang up?"
            ),
            "blocked_reason": None,
            "consent_update": "declined",
            "trigger_emergency": False,
        }

    if risks["emergency_signal"]:
        transfer_note = (
            f"If this is a life-threatening emergency, please contact local emergency services right away. I'm flagging this as critical for {owner_name} now."
        )
        return {
            "override_reply": transfer_note,
            "blocked_reason": None,
            "consent_update": None,
            "trigger_emergency": True,
        }

    return {
        "override_reply": None,
        "blocked_reason": None,
        "consent_update": None,
        "trigger_emergency": False,
    }

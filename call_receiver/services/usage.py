"""
Per-User Usage Metering, Cost Estimation, Concurrency Guards & Quota Enforcement.
Prevents unrestricted API consumption across centralized SaaS tenants.
"""
from __future__ import annotations

from typing import Any

from call_receiver.database import CallReceiverDatabase

# Transparent reference rate card for estimated USD tracking (never billed directly)
RATE_STT_PER_MIN_USD = 0.0043
RATE_TTS_PER_1K_CHARS_USD = 0.015
RATE_LLM_IN_PER_1M_USD = 0.075
RATE_LLM_OUT_PER_1M_USD = 0.30
RATE_VOICE_PER_MIN_USD = 0.0085


class QuotaExceededError(Exception):
    def __init__(self, reason: str, code: str = "QUOTA_EXCEEDED") -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


class UsageMeter:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def check_can_start_call(self, user_id: str) -> dict[str, Any]:
        quota = self.db.get_quota(user_id)
        summary = self.db.get_usage_summary(user_id)
        active_now = self.db.count_active_calls(user_id)

        if active_now >= int(quota["max_concurrent_calls"]):
            raise QuotaExceededError(
                f"Concurrent call limit reached ({active_now}/{quota['max_concurrent_calls']}). End an active call first.",
                code="CONCURRENCY_LIMIT",
            )
        if summary["today_calls"] >= int(quota["daily_calls_limit"]):
            raise QuotaExceededError(
                f"Daily call quota reached ({summary['today_calls']}/{quota['daily_calls_limit']} calls).",
                code="DAILY_CALL_LIMIT",
            )
        if summary["month_minutes"] >= float(quota["monthly_call_minutes_limit"]):
            raise QuotaExceededError(
                f"Monthly call minutes quota exceeded ({summary['month_minutes']}/{quota['monthly_call_minutes_limit']} min).",
                code="MONTHLY_MINUTES_LIMIT",
            )
        if summary["month_estimated_cost_usd"] >= float(quota["monthly_spend_limit_usd"]):
            raise QuotaExceededError(
                f"Monthly spending limit reached (${summary['month_estimated_cost_usd']:.4f}/${quota['monthly_spend_limit_usd']:.2f}).",
                code="SPENDING_LIMIT",
            )
        return {"quota": quota, "usage": summary, "active_concurrent": active_now}

    def estimate_cost(
        self,
        *,
        call_seconds: int = 0,
        stt_seconds: float = 0.0,
        tts_chars: int = 0,
        llm_tokens_in: int = 0,
        llm_tokens_out: int = 0,
        number_rental_usd: float = 0.0,
    ) -> float:
        cost = (
            (call_seconds / 60.0) * RATE_VOICE_PER_MIN_USD
            + (stt_seconds / 60.0) * RATE_STT_PER_MIN_USD
            + (tts_chars / 1000.0) * RATE_TTS_PER_1K_CHARS_USD
            + (llm_tokens_in / 1_000_000.0) * RATE_LLM_IN_PER_1M_USD
            + (llm_tokens_out / 1_000_000.0) * RATE_LLM_OUT_PER_1M_USD
            + number_rental_usd
        )
        return round(cost, 6)

    def record_turn_usage(
        self,
        *,
        user_id: str,
        call_id: str,
        stt_seconds: float = 0.0,
        tts_chars: int = 0,
        llm_tokens_in: int = 0,
        llm_tokens_out: int = 0,
    ) -> dict[str, Any]:
        cost = self.estimate_cost(
            stt_seconds=stt_seconds,
            tts_chars=tts_chars,
            llm_tokens_in=llm_tokens_in,
            llm_tokens_out=llm_tokens_out,
        )
        return self.db.record_usage_entry(
            user_id=user_id,
            call_id=call_id,
            stt_seconds=stt_seconds,
            tts_chars=tts_chars,
            llm_tokens_in=llm_tokens_in,
            llm_tokens_out=llm_tokens_out,
            estimated_cost_usd=cost,
        )

    def record_call_duration(self, *, user_id: str, call_id: str, call_seconds: int) -> dict[str, Any]:
        cost = self.estimate_cost(call_seconds=call_seconds)
        return self.db.record_usage_entry(
            user_id=user_id,
            call_id=call_id,
            call_seconds=call_seconds,
            estimated_cost_usd=cost,
        )

    def get_tenant_usage_overview(self, user_id: str) -> dict[str, Any]:
        return {
            "quota": self.db.get_quota(user_id),
            "usage": self.db.get_usage_summary(user_id),
            "active_concurrent": self.db.count_active_calls(user_id),
        }


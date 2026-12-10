"""
Urgency-Tiered Owner Notification Service (Blueprint Page 13).
Deduplicates alerts and reports honest delivery confirmation status.
"""
from __future__ import annotations

import logging
from typing import Any

import httpx

from call_receiver.database import CallReceiverDatabase

logger = logging.getLogger("call_receiver.services.notifications")


class NotificationService:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    async def notify_owner(
        self,
        *,
        user_id: str,
        call_id: str,
        priority: str,
        message: str,
        settings: dict[str, Any],
        phase: str = "post_call",
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        if priority == "suspected_spam":
            rec = self.db.record_notification(
                user_id=user_id,
                call_id=call_id,
                priority=priority,
                channel="spam_filter",
                delivery_status="filtered_history_only",
                message=message,
                dedup_key=f"{call_id}:{phase}:spam",
            )
            results.append(rec)
            return results

        if settings.get("notify_in_app", True):
            rec = self.db.record_notification(
                user_id=user_id,
                call_id=call_id,
                priority=priority,
                channel="in_app_dashboard",
                delivery_status="delivered",
                message=message,
                dedup_key=f"{call_id}:{phase}:in_app",
            )
            results.append(rec)

        webhook_url = (settings.get("notify_webhook_url") or "").strip()
        if settings.get("notify_webhook") and webhook_url.startswith(("http://", "https://")):
            dedup = f"{call_id}:{phase}:webhook"
            delivery_status = "failed_external"
            try:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    resp = await client.post(
                        webhook_url,
                        json={"call_id": call_id, "priority": priority, "message": message},
                    )
                    delivery_status = "delivered" if resp.is_success else f"failed_http_{resp.status_code}"
            except Exception as e:
                logger.warning("Owner webhook notification failed: %s", e)
            rec = self.db.record_notification(
                user_id=user_id,
                call_id=call_id,
                priority=priority,
                channel="webhook",
                delivery_status=delivery_status,
                message=message,
                dedup_key=dedup,
            )
            results.append(rec)

        return results

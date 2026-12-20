"""Cross-thread Kanban task targeting.

A task can be created for a messaging thread other than the caller's. The target is encoded as an
explicit Kanban notification subscription plus an ``assigned_to_thread`` task event; the notifier
wakes that thread into a normal turn so it can do the card. No dispatcher worker is spawned for an
inline target — the woken thread claims the work itself and completes it with the CLI.
"""

from __future__ import annotations

import logging
from typing import Any, Mapping, Optional

logger = logging.getLogger(__name__)

_DELIVERY_MODES = ("notify", "notify+wake", "wake")
_SUPPORTED_PLATFORMS = ("telegram",)


def normalize_target(raw: Any) -> Optional[dict[str, Any]]:
    """Validate a ``target`` object from ``kanban_create``/CLI flags."""
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        raise ValueError("target must be a mapping")
    platform = str(raw.get("platform") or "telegram").strip().lower()
    if platform not in _SUPPORTED_PLATFORMS:
        raise ValueError("target.platform must be one of: " + ", ".join(_SUPPORTED_PLATFORMS))
    chat_id = str(raw.get("chat_id") or "").strip()
    thread_id = str(raw.get("thread_id") or "").strip()
    if not chat_id:
        raise ValueError("target.chat_id is required")
    mode = str(raw.get("delivery_mode") or "wake").strip().lower()
    if mode not in _DELIVERY_MODES:
        raise ValueError("target.delivery_mode must be one of: " + ", ".join(_DELIVERY_MODES))
    return {
        "platform": platform,
        "chat_id": chat_id,
        "thread_id": thread_id,
        "delivery_mode": mode,
        "wake_on_create": bool(raw.get("wake_on_create", True)),
        "inline": bool(raw.get("inline", True)),
    }


def apply_target(conn, task_id: str, target: Mapping[str, Any], *, title: str = "",
                 body: str = "", profile: Optional[str] = None) -> dict[str, Any]:
    """Write the target subscription and the assignment event after task creation.

    Subscription/event bookkeeping failures are logged and swallowed: the card itself was created
    successfully and an operator can always add the subscription manually with notify-subscribe.
    """
    from hermes_cli import kanban_db as kb
    from hermes_cli.kanban_db_notify import add_notify_sub

    result = {"target": dict(target), "subscribed": False, "wake_queued": False}
    try:
        add_notify_sub(
            conn,
            task_id=task_id,
            platform=str(target["platform"]),
            chat_id=str(target["chat_id"]),
            thread_id=str(target.get("thread_id") or "") or None,
            chat_type="thread" if target.get("thread_id") else None,
            notifier_profile=profile,
            delivery_mode=str(target["delivery_mode"]),
        )
        result["subscribed"] = True
    except Exception as exc:
        logger.warning("kanban_target: could not subscribe %s to %s: %r", task_id, target, exc)

    if target.get("wake_on_create"):
        try:
            with kb.write_txn(conn):
                kb._append_event(conn, task_id, "assigned_to_thread", {
                    "title": str(title or "")[:200],
                    "body": str(body or "")[:2000],
                    "thread_id": str(target.get("thread_id") or ""),
                })
            result["wake_queued"] = True
        except Exception as exc:
            logger.warning("kanban_target: could not queue assignment wake for %s: %r", task_id, exc)
    return result


__all__ = ["apply_target", "normalize_target"]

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
# A Telegram session row can name a bare chat (DM, group) with no topic id. An explicit
# cross-thread target still requires thread_id; session-derived targets carry a known chat_type
# so the notifier can resume that chat's existing session instead of inventing a topic.
_THREADLESS_CHAT_TYPES = frozenset({"dm", "direct", "private", "group", "supergroup", "channel"})


def normalize_target(raw: Any) -> Optional[dict[str, Any]]:
    """Validate a ``target`` object from ``kanban_create``/CLI flags/REST."""
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        raise ValueError("target must be a mapping")
    platform = str(raw.get("platform") or "telegram").strip().lower()
    if platform not in _SUPPORTED_PLATFORMS:
        raise ValueError("target.platform must be one of: " + ", ".join(_SUPPORTED_PLATFORMS))
    chat_id = str(raw.get("chat_id") or "").strip()
    thread_id = str(raw.get("thread_id") or "").strip()
    chat_type = str(raw.get("chat_type") or "").strip().lower()
    if not chat_id:
        raise ValueError("target.chat_id is required")
    if platform == "telegram" and not thread_id and chat_type not in _THREADLESS_CHAT_TYPES:
        raise ValueError("target.thread_id is required for Telegram thread targets; without it the "
                         "card silently targets the DM root")
    mode = str(raw.get("delivery_mode") or "wake").strip().lower()
    if mode not in _DELIVERY_MODES:
        raise ValueError("target.delivery_mode must be one of: " + ", ".join(_DELIVERY_MODES))
    # A thread-shaped subscription needs a parent_chat_id anchor or the notifier's fail-closed
    # route gate skips it. For a Telegram DM topic the parent conversation IS the chat id.
    parent_chat_id = str(raw.get("parent_chat_id") or (chat_id if thread_id else "")).strip()
    target = {
        "platform": platform,
        "chat_id": chat_id,
        "thread_id": thread_id,
        "parent_chat_id": parent_chat_id,
        "notifier_profile": str(raw.get("notifier_profile") or "").strip() or None,
        "delivery_mode": mode,
        "wake_on_create": bool(raw.get("wake_on_create", True)),
        "inline": bool(raw.get("inline", True)),
    }
    # Optional session scope fields travel only when supplied so existing explicit targets keep
    # their exact shape; a session-derived target uses them to resume the same chat/user lane.
    if chat_type:
        target["chat_type"] = chat_type
    for key in ("user_id", "user_id_alt"):
        value = str(raw.get(key) or "").strip()
        if value:
            target[key] = value
    return target


def apply_target(conn, task_id: str, target: Mapping[str, Any], *, title: str = "",
                 body: str = "", profile: Optional[str] = None) -> dict[str, Any]:
    """Write the target subscription and the assignment event after task creation.

    Subscription/event bookkeeping failures are logged and swallowed: the card itself was created
    successfully and an operator can always add the subscription manually with notify-subscribe.
    """
    from hermes_cli import kanban_db as kb
    from hermes_cli.kanban_db_notify import add_notify_sub

    result = {"target": dict(target), "subscribed": False, "wake_queued": False}
    # An explicit target profile wins; otherwise the caller passes the assigned worker profile
    # (the thread that should do the work), not the profile that happened to create the card.
    profile = target.get("notifier_profile") or profile
    if not profile:
        try:
            from hermes_cli.profiles import current_profile_name

            profile = current_profile_name("default")
        except Exception:
            profile = None
    chat_type = str(target.get("chat_type") or ("thread" if target.get("thread_id") else "")).strip().lower()
    metadata = {
        k: v for k, v in (
            ("parent_chat_id", target.get("parent_chat_id") or ""),
            ("chat_type", chat_type),
        ) if v
    }
    try:
        add_notify_sub(
            conn,
            task_id=task_id,
            platform=str(target["platform"]),
            chat_id=str(target["chat_id"]),
            thread_id=str(target.get("thread_id") or "") or None,
            user_id=str(target.get("user_id") or "") or None,
            user_id_alt=str(target.get("user_id_alt") or "") or None,
            chat_type=chat_type or None,
            notifier_profile=profile,
            delivery_mode=str(target["delivery_mode"]),
            delivery_metadata=metadata or None,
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
                    "target": dict(target),
                })
            result["wake_queued"] = True
        except Exception as exc:
            logger.warning("kanban_target: could not queue assignment wake for %s: %r", task_id, exc)
    return result


def read_target(conn, task_id: str) -> Optional[dict[str, Any]]:
    """Return the cross-thread target recorded on a task, or None.

    The assignment event carries the full validated target; older rows without it are reconstructed
    from the notification subscription so `kanban show` still reports something useful.
    """
    from hermes_cli import kanban_db as kb
    from hermes_cli.kanban_db_notify import list_notify_subs

    for event in reversed(kb.list_events(conn, task_id)):
        if event.kind == "assigned_to_thread" and isinstance(event.payload, dict):
            target = event.payload.get("target")
            if isinstance(target, dict) and target:
                return dict(target)
    for sub in list_notify_subs(conn, task_id):
        metadata = sub.get("delivery_metadata") or {}
        if str(sub.get("platform") or "").lower() == "telegram" and sub.get("chat_id"):
            return {
                "platform": sub["platform"],
                "chat_id": sub["chat_id"],
                "thread_id": sub.get("thread_id") or "",
                "parent_chat_id": metadata.get("parent_chat_id") or sub["chat_id"],
                "notifier_profile": sub.get("notifier_profile") or None,
                "delivery_mode": sub.get("delivery_mode") or "notify",
            }
    return None


__all__ = ["apply_target", "normalize_target", "read_target"]

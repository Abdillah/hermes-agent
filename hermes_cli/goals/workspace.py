"""Workspace goal state — passive per-session context, injected every turn.

The chat-side half of Workspaces (design/20261226-workspaces.md §4): borrows
``/goal``'s storage pattern (a ``state_meta`` row keyed by session id, carried
across compression rotation) without its loop — no judge, no continuation
turns. The snapshot is injected ephemerally at turn assembly
(``agent/turn_context.py`` api_content sidecar); it is never written into the
transcript. Leave = delete the row (set empty; ``load`` treats it as absent).
"""

from __future__ import annotations

import hashlib
import json
import logging
from typing import Optional

from hermes_cli.goals.manager import _get_session_db, _warn_dropped_write
from hermes_cli.projects_db import normalize_workspace_goal

logger = logging.getLogger(__name__)


def _meta_key(session_id: str) -> str:
    return f"workspace_goal:{session_id}"


def goal_hash(goal: str) -> str:
    return hashlib.sha256(goal.encode("utf-8")).hexdigest()[:12]


def load_workspace_goal(session_id: str) -> Optional[dict]:
    """The workspace-goal snapshot for a session, or None (never raises)."""
    if not session_id:
        return None
    db = _get_session_db()
    if db is None:
        return None
    try:
        raw = db.state_meta.get(_meta_key(session_id))
        if not raw:
            return None
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("status") == "cleared" or not str(data.get("goal") or "").strip():
            return None
        return data
    except Exception as exc:  # defensive: a goal read must never break a turn
        logger.debug("WorkspaceGoal: get failed: %s", exc)
        return None


def save_workspace_goal(session_id: str, *, workspace_id: str, name: str, goal: str) -> bool:
    """Persist the snapshot for a session (idempotent overwrite). False when the store is unavailable."""
    if not session_id:
        return False
    normalized = normalize_workspace_goal(goal)
    db = _get_session_db()
    if db is None:
        _warn_dropped_write("WorkspaceGoal", "workspace_goal", session_id)
        return False
    snapshot = {
        "workspace_id": str(workspace_id or ""),
        "name": str(name or ""),
        "goal": normalized,
        "hash": goal_hash(normalized),
        "status": "active",
    }
    try:
        db.state_meta.set(_meta_key(session_id), json.dumps(snapshot, ensure_ascii=False))
        return True
    except Exception as exc:
        logger.debug("WorkspaceGoal: set failed: %s", exc)
        return False


def clear_workspace_goal(session_id: str) -> None:
    """Remove the snapshot (empty value reads as absent)."""
    if not session_id:
        return
    db = _get_session_db()
    if db is None:
        return
    try:
        db.state_meta.set(_meta_key(session_id), "")
    except Exception as exc:
        logger.debug("WorkspaceGoal: clear failed: %s", exc)


def migrate_workspace_goal(old_session_id: str, new_session_id: str, *, reason: str = "") -> bool:
    """Carry the snapshot across a compression rotation (mirrors ``migrate_goal_to_session``).

    Clears the parent only if its row still holds the exact value copied
    (compare-and-set), so a goal edit/leave racing the migration is never
    clobbered or resurrected. Best-effort, never raises.
    """
    if not old_session_id or not new_session_id or old_session_id == new_session_id:
        return False
    try:
        db = _get_session_db()
        if db is None:
            return False
        raw = db.state_meta.get(_meta_key(old_session_id))
        if not raw:
            return False
        data = json.loads(raw)
        if not isinstance(data, dict) or not str(data.get("goal") or "").strip():
            return False
        if db.state_meta.get(_meta_key(new_session_id)):
            return False  # child already has one (resumed lineage) — never clobber
        db.state_meta.set(_meta_key(new_session_id), raw)
        cleared = db.state_meta.replace(_meta_key(old_session_id), raw, "")
        logger.debug("WorkspaceGoal: migrated %s -> %s (%s, cleared=%s)",
                     old_session_id, new_session_id, reason or "rotation", cleared)
        return True
    except Exception as exc:  # pragma: no cover - defensive
        logger.debug("WorkspaceGoal: migration failed: %s", exc)
        return False


def workspace_goal_block(session_id: str) -> str:
    """The fenced per-turn injection block for a member session, or "" when not a member."""
    snap = load_workspace_goal(session_id)
    if snap is None:
        return ""
    name = str(snap.get("name") or "Workspace")
    goal = str(snap.get("goal") or "")
    return (
        f"[Workspace goal — standing context set by the user for Workspace “{name}”]\n"
        f"Goal: {goal}\n"
        "Treat the goal as standing context for this chat: it frames how you "
        "interpret new requests. It does not by itself start new work."
    )

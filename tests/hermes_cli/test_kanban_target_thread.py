"""Cross-thread Kanban task targeting (create-for-thread + wake on create)."""

from __future__ import annotations

import argparse
import json

import pytest

from agent.i18n import t
from hermes_cli import kanban as kc
from gateway.kanban_watchers_notifier import TERMINAL_KINDS, _WAKE_KINDS
from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli import kanban_db_notify as kbn
from hermes_cli.kanban_target import apply_target, normalize_target
from tools.kanban_tools_schemas import KANBAN_CREATE_SCHEMA


def test_normalize_target_defaults_and_validation():
    target = normalize_target({"chat_id": "6771346637", "thread_id": "2171"})
    assert target == {
        "platform": "telegram",
        "chat_id": "6771346637",
        "thread_id": "2171",
        "parent_chat_id": "6771346637",
        "notifier_profile": None,
        "delivery_mode": "wake",
        "wake_on_create": True,
        "inline": True,
    }
    assert normalize_target(None) is None
    with pytest.raises(ValueError, match="chat_id"):
        normalize_target({"platform": "telegram"})
    with pytest.raises(ValueError, match="thread_id"):
        normalize_target({"platform": "telegram", "chat_id": "6771346637"})
    with pytest.raises(ValueError, match="delivery_mode"):
        normalize_target({"chat_id": "1", "delivery_mode": "bogus"})


def test_create_schema_exposes_target():
    props = KANBAN_CREATE_SCHEMA["parameters"]["properties"]
    assert "target" in props
    assert "chat_id" in props["target"]["required"]


def test_apply_target_writes_subscription_and_assignment_event(kanban_home):
    with kbc.connect_closing() as conn:
        tid = kb.create_task(conn, title="Cross-thread task", assignee="deviant")
        target = normalize_target({
            "chat_id": "6771346637", "thread_id": "2171", "delivery_mode": "wake",
        })
        result = apply_target(conn, tid, target, title="Cross-thread task", body="Do it", profile="deviant")

        assert result["subscribed"] is True
        assert result["wake_queued"] is True
        subs = kbn.list_notify_subs(conn, tid)
        assert any(
            s["platform"] == "telegram" and s["chat_id"] == "6771346637"
            and s["thread_id"] == "2171" and s["delivery_mode"] == "wake"
            and s.get("notifier_profile") == "deviant"
            and (s.get("delivery_metadata") or {}).get("parent_chat_id") == "6771346637"
            for s in subs
        )
        assert any(e.kind == "assigned_to_thread" for e in kb.list_events(conn, tid))


def test_show_reports_target(kanban_home, capsys):
    with kbc.connect_closing() as conn:
        tid = kb.create_task(conn, title="Show target", assignee="deviant")
        target = normalize_target({"chat_id": "6771346637", "thread_id": "2171"})
        apply_target(conn, tid, target, title="Show target")

    kc._cmd_show(argparse.Namespace(task_id=tid, json=True, state_type=None, state_name=None))
    payload = json.loads(capsys.readouterr().out)
    assert payload["target"]["chat_id"] == "6771346637"
    assert payload["target"]["thread_id"] == "2171"
    assert payload["target"]["delivery_mode"] == "wake"


def test_assignment_event_is_delivered_and_wakes():
    assert "assigned_to_thread" in TERMINAL_KINDS
    assert "assigned_to_thread" in _WAKE_KINDS
    assert "assigned here" in t("gateway.kanban.ping.assigned_to_thread", head="H", title="T", task_id="x")
    assert "kanban show" in t("gateway.kanban.wake.assigned_guidance", task_id="t_abc")

"""Workspace goal per-turn injection fidelity (design/20261226-workspaces.md §4/H1).

The goal block must reach the wire via the api_content sidecar (stored row
content stays clean), must not appear for non-member sessions, and must stop
the turn after leave (state row cleared) — with no waking turn involved.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from agent.turn_context import compose_user_api_content
from hermes_cli.goals.workspace import clear_workspace_goal, save_workspace_goal
from tests.agent.test_api_content_sidecar import _FakeAgent, _build


@pytest.fixture(autouse=True)
def _stub_runtime_main():
    with patch("agent.auxiliary_client.set_runtime_main", lambda *a, **k: None):
        yield


def _no_plugin_context():
    return patch("hermes_cli.plugins.invoke_hook", return_value=[])


class TestWorkspaceGoalInjection:
    def test_member_session_carries_goal_on_the_wire_only(self):
        agent = _FakeAgent()
        assert save_workspace_goal(agent.session_id, workspace_id="w_1", name="Launch", goal="Ship Friday")
        with _no_plugin_context():
            ctx = _build(agent)
        msg = ctx.messages[ctx.current_turn_user_idx]
        assert msg["content"] == "hello"  # stored/clean content untouched
        assert "Ship Friday" in msg["api_content"]
        assert msg["api_content"] == compose_user_api_content(
            "hello", ctx.ext_prefetch_cache, ctx.plugin_user_context
        )
        assert agent.api_content_at_persist == msg["api_content"]

    def test_non_member_session_has_no_stamp(self):
        agent = _FakeAgent()
        with _no_plugin_context():
            ctx = _build(agent)
        assert "api_content" not in ctx.messages[ctx.current_turn_user_idx]

    def test_leave_stops_injection_next_turn(self):
        agent = _FakeAgent()
        save_workspace_goal(agent.session_id, workspace_id="w_1", name="Launch", goal="Ship Friday")
        clear_workspace_goal(agent.session_id)
        with _no_plugin_context():
            ctx = _build(agent)
        assert "api_content" not in ctx.messages[ctx.current_turn_user_idx]

    def test_multimodal_turn_carries_goal_as_text_part(self):
        agent = _FakeAgent()
        save_workspace_goal(agent.session_id, workspace_id="w_1", name="Launch", goal="Ship Friday")
        blocks = [{"type": "image_url", "image_url": {"url": "data:img"}}]
        with _no_plugin_context():
            ctx = _build(
                agent,
                user_message=blocks,
                summarize_user_message_for_log=lambda _m: "[image]",
            )
        msg = ctx.messages[ctx.current_turn_user_idx]
        texts = [p.get("text", "") for p in msg["content"] if isinstance(p, dict)]
        assert any("Ship Friday" in t for t in texts)

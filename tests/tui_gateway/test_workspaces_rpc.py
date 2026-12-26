"""Two-home probe for workspaces.* (design/20261226-workspaces.md H9).

A Workspace under the launch profile (alpha) filing a chat from profile beta
(same gateway process, different homes): the workspace list is alpha's, the
goal state row lands only in beta's home, and neither leaks into the other
scope. Uses the same binding harness as the projects scope tests.
"""

from __future__ import annotations

import contextlib
from pathlib import Path

import pytest

from hermes_constants import reset_hermes_home_override, set_hermes_home_override
from persistence_assembly import open_persistence, profile_scope
from tui_gateway import server


def _call(method, params=None):
    handler = server._methods[method]
    resp = handler(1, params or {})
    assert "error" not in resp, resp.get("error")
    return resp["result"]


def _profile_dir(tmp_path: Path, name: str) -> Path:
    home = tmp_path / "homes" / name
    home.mkdir(parents=True, exist_ok=True)
    (home / "config.yaml").write_text("{}\n", encoding="utf-8")
    return home


def _bind_profiles(monkeypatch, tmp_path: Path, homes: dict[str, Path]) -> None:
    monkeypatch.setattr(
        "hermes_cli.profiles.get_profile_dir",
        lambda name: homes.get(name, tmp_path / "homes" / "missing" / name),
    )


@contextlib.contextmanager
def _serving_launch_profile(launch_home: Path):
    token = set_hermes_home_override(launch_home)
    prev_db, prev_error, prev_home = server._db, server._db_error, server._hermes_home
    server._hermes_home = launch_home
    server._db = open_persistence(profile_scope(home=launch_home), eager=True)
    server._db_error = None
    try:
        yield
    finally:
        server._db.close()
        server._db, server._db_error, server._hermes_home = prev_db, prev_error, prev_home
        reset_hermes_home_override(token)


@pytest.fixture()
def homes(tmp_path, monkeypatch):
    alpha = _profile_dir(tmp_path, "alpha")
    beta = _profile_dir(tmp_path, "beta")
    _bind_profiles(monkeypatch, tmp_path, {"default": alpha, "beta": beta})
    return alpha, beta


def test_workspace_isolated_per_profile_home(homes):
    alpha_home, _beta_home = homes
    with _serving_launch_profile(alpha_home):
        created = _call("workspaces.create", {"name": "Launch", "goal": "Ship Friday"})["workspace"]
        alpha_list = _call("workspaces.list")["workspaces"]
        beta_list = _call("workspaces.list", {"profile": "beta"})["workspaces"]
    assert created["goal"] == "Ship Friday"
    assert [w["id"] for w in alpha_list] == [created["id"]]
    assert beta_list == []


def test_set_member_goal_lands_only_in_member_home(homes):
    alpha_home, beta_home = homes
    with _serving_launch_profile(alpha_home):
        ws = _call("workspaces.create", {"name": "Launch", "goal": "Ship Friday"})["workspace"]
        _call("workspaces.set_member_goal", {
            "profile": "beta", "session_id": "ses-b", "workspace_id": ws["id"],
            "name": "Launch", "goal": "Ship Friday",
        })
    with open_persistence(profile_scope(home=beta_home)) as db:
        assert db.state_meta.get("workspace_goal:ses-b")
    with open_persistence(profile_scope(home=alpha_home)) as db:
        assert db.state_meta.get("workspace_goal:ses-b") is None


def test_add_member_single_membership_across_workspaces(homes):
    alpha_home, _beta_home = homes
    with _serving_launch_profile(alpha_home):
        a = _call("workspaces.create", {"name": "A"})["workspace"]
        b = _call("workspaces.create", {"name": "B"})["workspace"]
        member = {"kind": "chat", "connection_id": "inst-1", "member_profile": "beta", "resource_id": "root-1"}
        _call("workspaces.add_member", {"id": a["id"], **member})
        _call("workspaces.add_member", {"id": b["id"], **member})
        a_now = _call("workspaces.get", {"id": a["id"]})["workspace"]
        b_now = _call("workspaces.get", {"id": b["id"]})["workspace"]
        beta_list = _call("workspaces.list", {"profile": "beta"})["workspaces"]
    assert a_now["members"] == []
    assert len(b_now["members"]) == 1 and b_now["members"][0]["resource_id"] == "root-1"
    # Beta's own workspace list stays empty: membership lives on the authority (alpha/default).
    assert beta_list == []

"""Workspaces: cross-agent collections of chats and rooms (design/20261226-workspaces.md)."""

from __future__ import annotations

import pytest

from hermes_cli import projects_db as pdb
from hermes_cli.goals.workspace import (
    clear_workspace_goal,
    load_workspace_goal,
    migrate_workspace_goal,
    save_workspace_goal,
    workspace_goal_block,
)


@pytest.fixture
def conn(tmp_path):
    c = pdb.connect(db_path=tmp_path / "projects.db")
    try:
        yield c
    finally:
        c.close()


def test_create_get_list_workspace(conn):
    wid = pdb.create_workspace(conn, name="Launch Prep", goal="Ship Friday")
    ws = pdb.get_workspace(conn, wid)
    assert ws is not None
    assert ws.slug == "launch-prep"
    assert ws.goal == "Ship Friday"
    assert ws.members == []
    assert pdb.get_workspace(conn, "launch-prep").id == wid
    assert [w.id for w in pdb.list_workspaces(conn)] == [wid]
    d = ws.to_dict()
    assert d["archived"] is False and d["members"] == [] and d["created_at"] == ws.created_at


def test_goal_cap_and_whitespace_collapse(conn):
    wid = pdb.create_workspace(conn, name="W", goal="  ship   it\nnow ")
    assert pdb.get_workspace(conn, wid).goal == "ship it now"
    with pytest.raises(ValueError):
        pdb.create_workspace(conn, name="W2", goal="x" * 501)
    with pytest.raises(ValueError):
        pdb.update_workspace(conn, wid, goal="y" * 501)


def test_update_and_archive_workspace(conn):
    wid = pdb.create_workspace(conn, name="Old", goal="g1", icon="i", color="red")
    assert pdb.update_workspace(conn, wid, name="New", goal="")
    ws = pdb.get_workspace(conn, wid)
    assert ws.name == "New" and ws.goal == "" and ws.icon == "i"
    assert pdb.update_workspace(conn, wid, icon="")
    assert pdb.get_workspace(conn, wid).icon is None
    assert pdb.archive_workspace(conn, wid)
    assert pdb.list_workspaces(conn) == []
    assert len(pdb.list_workspaces(conn, include_archived=True)) == 1
    assert pdb.restore_workspace(conn, wid)
    assert len(pdb.list_workspaces(conn)) == 1


def test_add_member_single_membership_moves(conn):
    a = pdb.create_workspace(conn, name="A")
    b = pdb.create_workspace(conn, name="B")
    member = dict(kind="chat", connection_id="inst-1", profile="researcher", resource_id="root-1")
    assert pdb.add_workspace_member(conn, a, **member)
    assert pdb.add_workspace_member(conn, b, **member)  # moves, never duplicates
    assert pdb.workspace_for_resource(conn, **member).id == b
    assert pdb.get_workspace(conn, a).members == []
    assert len(pdb.get_workspace(conn, b).members) == 1


def test_room_member_and_remove(conn):
    wid = pdb.create_workspace(conn, name="W")
    member = dict(kind="room", connection_id="inst-2", profile="default", resource_id="room-9")
    assert pdb.add_workspace_member(conn, wid, **member)
    ws = pdb.get_workspace(conn, wid)
    assert ws.members[0].kind == "room" and ws.members[0].resource_id == "room-9"
    assert pdb.remove_workspace_member(conn, wid, **member)
    assert pdb.get_workspace(conn, wid).members == []
    assert pdb.workspace_for_resource(conn, **member) is None


def test_member_validation(conn):
    wid = pdb.create_workspace(conn, name="W")
    with pytest.raises(ValueError):
        pdb.add_workspace_member(conn, wid, kind="bogus", connection_id="i", profile="p", resource_id="r")
    with pytest.raises(ValueError):
        pdb.add_workspace_member(conn, wid, kind="chat", connection_id="i", profile="p", resource_id=" ")
    assert pdb.add_workspace_member(conn, "missing", kind="chat", connection_id="i", profile="p", resource_id="r") is False


def test_delete_workspace_cascades_members(conn):
    wid = pdb.create_workspace(conn, name="W")
    pdb.add_workspace_member(conn, wid, kind="chat", connection_id="i", profile="p", resource_id="r1")
    assert pdb.delete_workspace(conn, wid)
    assert pdb.workspace_for_resource(conn, kind="chat", connection_id="i", profile="p", resource_id="r1") is None


def test_workspace_goal_state_roundtrip_and_block():
    assert save_workspace_goal("ses-1", workspace_id="w_1", name="Launch", goal="Ship Friday")
    snap = load_workspace_goal("ses-1")
    assert snap["goal"] == "Ship Friday" and snap["workspace_id"] == "w_1" and snap["hash"]
    block = workspace_goal_block("ses-1")
    assert "Ship Friday" in block and "Launch" in block
    clear_workspace_goal("ses-1")
    assert load_workspace_goal("ses-1") is None
    assert workspace_goal_block("ses-1") == ""


def test_workspace_goal_migrates_on_rotation_and_clears_parent():
    assert save_workspace_goal("ses-old", workspace_id="w_1", name="Launch", goal="Ship Friday")
    assert migrate_workspace_goal("ses-old", "ses-new", reason="compression") is True
    assert load_workspace_goal("ses-new")["goal"] == "Ship Friday"
    assert load_workspace_goal("ses-old") is None
    # Same-id (in-place compaction) is a no-op and keeps the row.
    assert migrate_workspace_goal("ses-new", "ses-new") is False
    assert load_workspace_goal("ses-new") is not None


def test_worker_automation_migration_carries_workspace_goal():
    """Canonical path: the owner-side worker migration (compression_automation early-returns
    for RuntimeSessionStore) moves workspace_goal rows parent -> child and clears the parent."""
    import sqlite3

    from persistence.sqlite.workers._compression import _migrate_rotation_automation
    from session_rules.automation import WorkspaceGoalState

    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE state_meta (key TEXT PRIMARY KEY, value TEXT)")
    snap = WorkspaceGoalState(workspace_id="w_1", name="Launch", goal="Ship Friday", hash="abc")
    conn.execute("INSERT INTO state_meta VALUES ('workspace_goal:parent', ?)", (snap.to_json(),))
    conn.execute("INSERT INTO state_meta VALUES ('workspace_goal:empty', '')")

    class _Holder:
        def set_meta(self_, key, value, cursor=None):
            cursor.execute("INSERT OR REPLACE INTO state_meta VALUES (?, ?)", (key, value))

    _migrate_rotation_automation(_Holder(), conn, "parent", "child")
    child = conn.execute("SELECT value FROM state_meta WHERE key='workspace_goal:child'").fetchone()
    assert WorkspaceGoalState.from_json(child[0]).goal == "Ship Friday"
    parent = conn.execute("SELECT value FROM state_meta WHERE key='workspace_goal:parent'").fetchone()
    assert WorkspaceGoalState.from_json(parent[0]).status == "cleared"
    # Empty rows are skipped, not parsed.
    _migrate_rotation_automation(_Holder(), conn, "empty", "child2")
    assert conn.execute("SELECT 1 FROM state_meta WHERE key='workspace_goal:child2'").fetchone() is None


def test_workspace_goal_migration_never_clobbers_child_or_resurrects():
    save_workspace_goal("ses-child", workspace_id="w_9", name="Other", goal="Child goal")
    save_workspace_goal("ses-parent", workspace_id="w_1", name="Launch", goal="Parent goal")
    assert migrate_workspace_goal("ses-parent", "ses-child") is False
    assert load_workspace_goal("ses-child")["goal"] == "Child goal"
    # Parent row untouched on refusal (its own save still wins there).
    assert load_workspace_goal("ses-parent")["goal"] == "Parent goal"

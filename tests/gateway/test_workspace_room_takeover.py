"""Two-gateway room takeover for Workspace joining (design/20261226-workspaces.md M3).

Exercises the real primitives end to end at store level: room lives on gateway A,
its log replicates to gateway B, B promotes at epoch+1 with an owner claim, A
demotes and is fenced, and the Workspace goal filed on B composes into the
discussion prompt on the new authority.
"""

from __future__ import annotations

import pytest

import gateway.hosted_room_replicas as replicas
from gateway.hosted_room_discussion import _context_lines, plan_next_task
from hermes_cli import projects_db as pdb
from hermes_cli.install_identity import get_install_id
from persistence.gateway.hosted_rooms import HostedRoomError
from persistence_assembly import open_persistence, profile_scope

MEMBERS = [
    {"member_id": "m-alice", "profile": "default", "handle": "alice"},
    {"member_id": "m-bob", "profile": "reviewer", "handle": "bob"},
]
USER = {"kind": "user", "id": "tek"}


def _home(tmp_path, name):
    home = tmp_path / name
    home.mkdir(parents=True)
    return home


def test_takeover_replicate_promote_demote_and_goal_composition(tmp_path, monkeypatch):
    home_a = _home(tmp_path, "a")
    home_b = _home(tmp_path, "b")
    store_a = open_persistence(profile_scope(home=home_a))
    store_b = open_persistence(profile_scope(home=home_b))
    try:
        # --- Room lives on A: one user message + context. A's authority id is its
        # real minted install identity (demote fences on local-gateway equality). ---
        monkeypatch.setenv("HERMES_HOME", str(home_a))
        AUTH_A = f"install:{get_install_id()}"
        store_a.hosted_rooms.create_room(
            placement="profile", room_id="room-1", name="Launch Room",
            members=MEMBERS, authority_gateway_id=AUTH_A)
        store_a.hosted_rooms.append_event(
            placement="profile", room_id="room-1", event_id="e1", kind="message.user",
            actor=USER, payload={"text": "plan the launch", "thread_id": "t1"},
            authority_gateway_id=AUTH_A, authority_epoch=1)
        store_a.hosted_rooms.append_event(
            placement="profile", room_id="room-1", event_id="ctx1", kind="room.context_set",
            actor={"kind": "system", "id": "room-control"},
            payload={"purpose": "Ship Friday", "notes": "", "routing": "everyone", "lead_member_id": ""},
            authority_gateway_id=AUTH_A, authority_epoch=1)

        # --- Replicate verbatim pages A -> B until caught up. ---
        monkeypatch.setenv("HERMES_HOME", str(home_b))
        cursor = 0
        while True:
            page = store_a.hosted_rooms.read_events(
                placement="profile", room_id="room-1", since_seq=cursor, limit=2)
            result = replicas.ingest_page(
                store_b, placement="profile", room_id="room-1", room_name="Launch Room",
                members=MEMBERS, page=page)
            cursor = result["stored_seq"]
            if result["caught_up"]:
                break

        # --- Promote on B (workspace-join reason, owner claim for the actor). ---
        promoted = replicas.promote_replica(
            store_b, placement="profile", room_id="room-1", reason="workspace-join",
            owner_actor="install:owner-b")
        assert promoted["authority_epoch"] == 2
        assert promoted["previous_gateway_id"] == AUTH_A
        assert store_b.hosted_rooms.owner("room-1") == "install:owner-b"
        room_b = store_b.hosted_rooms.room_state(placement="profile", room_id="room-1")
        assert room_b["authority_gateway_id"] == promoted["authority_gateway_id"]
        events_b = store_b.hosted_rooms.read_events(
            placement="profile", room_id="room-1", since_seq=0, limit=100)["events"]
        kinds = [e["kind"] for e in events_b]
        assert "authority.claimed" in kinds and kinds.index("message.user") < kinds.index("authority.claimed")

        # --- Demote A: old authority fences itself; stale appends are rejected. ---
        monkeypatch.setenv("HERMES_HOME", str(home_a))
        demoted = replicas.demote_room(
            store_a, placement="profile", room_id="room-1",
            observed_gateway_id=promoted["authority_gateway_id"],
            observed_epoch=promoted["authority_epoch"])
        assert demoted["idempotent"] is False
        with pytest.raises(HostedRoomError):
            store_a.hosted_rooms.append_event(
                placement="profile", room_id="room-1", event_id="stale", kind="message.user",
                actor=USER, payload={"text": "split brain", "thread_id": "t1"},
                authority_gateway_id=AUTH_A, authority_epoch=1)

        # --- Workspace goal filed on B composes into the discussion prompt. ---
        monkeypatch.setenv("HERMES_HOME", str(home_b))
        install_b = get_install_id()
        conn = pdb.connect(db_path=home_b / "projects.db")
        try:
            wid = pdb.create_workspace(conn, name="Launch", goal="Workspace-wide: no pricing claims")
            assert pdb.add_workspace_member(
                conn, wid, kind="room", connection_id=install_b, profile="default", resource_id="room-1")
        finally:
            conn.close()
        ws = pdb.workspace_goal_for_room(
            home_b, connection_ids=[install_b, f"install:{install_b}"], resource_id="room-1")
        assert ws is not None and ws.goal == "Workspace-wide: no pricing claims"
        lines = _context_lines({"purpose": "Ship Friday", "notes": "",
                                 "workspace_goal": ws.goal, "workspace_name": ws.name})
        assert any("Workspace goal" in line and "no pricing claims" in line for line in lines)

        decision = plan_next_task(
            room_b, events_b, local_profiles=("default", "reviewer"),
            room_context={"purpose": "Ship Friday", "notes": "",
                          "workspace_goal": ws.goal, "workspace_name": ws.name})
        assert decision.task is not None
        assert "no pricing claims" in decision.task.payload["prompt"]
    finally:
        store_a.close()
        store_b.close()

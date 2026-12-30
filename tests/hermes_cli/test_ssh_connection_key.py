"""Behaviour contracts for saved-machine SSH key references from .env / environment."""
from __future__ import annotations

import stat
from pathlib import Path

import pytest

from hermes_cli import gateway_connections_ssh as facade
from hermes_cli import machines_cmd
from hermes_cli.gateway_connections_ssh_transport import SshResult
from hermes_cli.ssh_connection_key import (
    SshKeyEnvError,
    materialize_private_key,
    resolve_connection_key_path,
    resolve_env_refs,
    resolve_ssh_key_path,
)

PEM = (
    "-----BEGIN OPENSSH PRIVATE KEY-----\n"
    "AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH\n"
    "-----END OPENSSH PRIVATE KEY-----\n"
)


def test_env_refs_support_braces_env_prefix_and_bare_form():
    env = {"MY_KEY": "/keys/id"}
    assert resolve_env_refs("${MY_KEY}", env) == "/keys/id"
    assert resolve_env_refs("${env:MY_KEY}", env) == "/keys/id"
    assert resolve_env_refs("$MY_KEY", env) == "/keys/id"
    assert resolve_env_refs("/literal/$MY_KEY.pub", env) == "/literal//keys/id.pub"
    assert resolve_env_refs("/literal/key", env) == "/literal/key"


@pytest.mark.parametrize("name", ["MISSING_KEY", "EMPTY_KEY"])
def test_missing_or_empty_env_ref_fails_with_the_variable_name(name):
    with pytest.raises(SshKeyEnvError, match=name):
        resolve_env_refs("${MISSING_KEY}" if name == "MISSING_KEY" else "${EMPTY_KEY}", {"EMPTY_KEY": "  "})


def test_non_env_secret_source_fails_clearly():
    with pytest.raises(SshKeyEnvError, match="unsupported source"):
        resolve_env_refs("${bitwarden:MY_KEY}", {})


def test_dotenv_is_read_over_the_process_environment_and_expands_templates(tmp_path):
    (tmp_path / ".env").write_text(
        "MY_KEY=/keys/from-dotenv\n"
        "BASE=/keys\n"
        "COMPOSED=${BASE}/composed\n",
        encoding="utf-8",
    )
    (tmp_path / "home").mkdir()
    raw = resolve_ssh_key_path("${MY_KEY}", root=tmp_path, env={"MY_KEY": "/keys/from-process"})
    assert raw == "/keys/from-dotenv"
    composed = resolve_ssh_key_path("${COMPOSED}", root=tmp_path, env={})
    assert composed == "/keys/composed"


def test_tilde_is_expanded_for_resolved_key_paths(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    assert resolve_ssh_key_path("~/.ssh/hermes_ed25519", env={}) == str(home / ".ssh" / "hermes_ed25519")
    assert resolve_ssh_key_path("${KEY}", env={"KEY": "~/.ssh/hermes_ed25519"}) == str(
        home / ".ssh" / "hermes_ed25519"
    )


def test_private_key_text_is_materialized_to_a_private_deterministic_file(tmp_path):
    path = resolve_ssh_key_path("${PRIVATE_KEY}", root=tmp_path, env={"PRIVATE_KEY": PEM})
    key_file = Path(path)
    assert key_file.parent == tmp_path / "desktop-ssh" / "keys"
    assert key_file.read_text(encoding="utf-8") == PEM
    assert stat.S_IMODE(key_file.stat().st_mode) == 0o600
    assert stat.S_IMODE(key_file.parent.stat().st_mode) == 0o700
    # Same key text always lands on the same path; different text gets another file.
    assert materialize_private_key(PEM, tmp_path) == path
    other = resolve_ssh_key_path("${PRIVATE_KEY}", root=tmp_path, env={"PRIVATE_KEY": PEM + "\n"})
    assert other == path
    assert resolve_ssh_key_path("${OTHER}", root=tmp_path, env={"OTHER": PEM.replace("AAAA", "ZZZZ")}) != path


def test_probe_uses_key_path_resolved_from_dotenv(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / ".env").write_text("MY_SSH_KEY=/keys/from-dotenv\n", encoding="utf-8")
    seen: list[list[str]] = []

    def fake_run_ssh(_binary, args, **_kw):
        seen.append(args)
        return SshResult(0, "Linux\nx86_64\nbox\n/usr/local/bin/hermes\n", "")

    monkeypatch.setattr("hermes_cli.machines_cmd.resolve_ssh_binary", lambda **_kw: "/usr/bin/ssh")
    monkeypatch.setattr("hermes_cli.machines_cmd.run_ssh", fake_run_ssh)
    entry = {
        "id": "box", "label": "Box", "kind": "ssh", "host": "box.lan",
        "keyPath": "${MY_SSH_KEY}",
    }
    result = machines_cmd.probe_ssh_machine(entry)
    assert result["ok"] is True
    assert seen and seen[0][seen[0].index("-i") + 1] == "/keys/from-dotenv"
    # The stored reference stays verbatim.
    assert entry["keyPath"] == "${MY_SSH_KEY}"


def test_probe_reports_a_missing_key_env_var_without_dialling(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    called = False

    def fake_run_ssh(*_args, **_kw):
        nonlocal called
        called = True

    monkeypatch.setattr("hermes_cli.machines_cmd.resolve_ssh_binary", lambda **_kw: "/usr/bin/ssh")
    monkeypatch.setattr("hermes_cli.machines_cmd.run_ssh", fake_run_ssh)
    result = machines_cmd.probe_ssh_machine({
        "id": "box", "label": "Box", "kind": "ssh", "host": "box.lan", "keyPath": "${ABSENT_KEY}",
    })
    assert result["ok"] is False
    assert "ABSENT_KEY" in result["error"]
    assert called is False


def test_gateway_tunnel_resolves_key_path_from_dotenv_before_connecting(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("MY_SSH_KEY=/keys/from-dotenv\n", encoding="utf-8")
    captured: dict = {}

    def fake_bootstrap(connection, root, previous):
        captured["connection"] = connection
        captured["root"] = root
        return facade.SshTarget("http://127.0.0.1:1", "tok", 1, 2, 3, False, "0.1")

    monkeypatch.setattr(facade, "_bootstrap", fake_bootstrap)
    connection = {
        "id": f"env-key-{tmp_path.name}", "kind": "ssh", "label": "Box", "host": "box.lan",
        "keyPath": "${MY_SSH_KEY}",
    }
    facade.ensure_tunnel(connection, root=tmp_path)
    assert captured["connection"]["keyPath"] == "/keys/from-dotenv"
    assert connection["keyPath"] == "${MY_SSH_KEY}"


def test_gateway_tunnel_reports_a_missing_key_env_var(tmp_path):
    connection = {
        "id": f"env-key-missing-{tmp_path.name}", "kind": "ssh", "label": "Box", "host": "box.lan",
        "keyPath": "${NO_SUCH_KEY}",
    }
    with pytest.raises(facade.SshReachError) as exc:
        facade.ensure_tunnel(connection, root=tmp_path)
    assert "NO_SUCH_KEY" in str(exc.value)
    assert exc.value.kind == "unknown"

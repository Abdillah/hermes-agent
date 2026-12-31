"""Cloud install scopes bind the default root even when the default profile is disabled."""

from __future__ import annotations


def test_default_scope_resolves_root_when_default_profile_is_disabled(tmp_path, monkeypatch):
    from hermes_cli.cloud_agents import accounts
    from hermes_cli.web_server_profiles import _hermes_home_scope
    from hermes_constants import get_hermes_home

    root = tmp_path / "hermes"
    other = root / "profiles" / "other"
    other.mkdir(parents=True)
    (root / "config.yaml").write_text("enable: false\n", encoding="utf-8")
    (other / "config.yaml").write_text("{}\n", encoding="utf-8")
    monkeypatch.setenv("HERMES_HOME", str(root))

    with accounts.default_scope():
        assert get_hermes_home().resolve() == root.resolve()

    with _hermes_home_scope(other), accounts.default_scope():
        assert get_hermes_home().resolve() == root.resolve()

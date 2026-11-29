"""Generated systemd units carry the package-manager install env.

systemd starts the interpreter directly, so it never sees the ``hermes`` wrapper's exports
(``HERMES_BUNDLED_LOCALES`` and friends). Without the allowlist the gateway silently loses its
bundled assets — the locales bug that motivated this contract.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from hermes_cli import gateway as gateway_cli
from hermes_cli.gateway_bundled_env import SYSTEMD_INSTALL_ENV_VARS


@pytest.fixture
def unit_env(tmp_path, monkeypatch):
    """A temp profile with every allowlisted install var cleared first."""
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    for name in (*SYSTEMD_INSTALL_ENV_VARS, "HERMES_BUNDLED_SKILLS", "HERMES_OPTIONAL_SKILLS"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(gateway_cli, "get_systemd_unit_path", lambda system=False: tmp_path / "gw.service")
    return home


def test_install_env_is_persisted(unit_env, monkeypatch):
    monkeypatch.setenv("HERMES_BUNDLED_LOCALES", "/opt/hermes/locales")
    monkeypatch.setenv("HERMES_BUNDLED_PLUGINS", "/opt/hermes/plugins")
    monkeypatch.setenv("HERMES_OPTIONAL_MCPS", "/opt/hermes/optional-mcps")
    monkeypatch.setenv("HERMES_PYTHON", "/opt/hermes/bin/python3")

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert 'Environment="HERMES_BUNDLED_LOCALES=/opt/hermes/locales"' in unit
    assert 'Environment="HERMES_BUNDLED_PLUGINS=/opt/hermes/plugins"' in unit
    assert 'Environment="HERMES_OPTIONAL_MCPS=/opt/hermes/optional-mcps"' in unit
    assert 'Environment="HERMES_PYTHON=/opt/hermes/bin/python3"' in unit


def test_unset_install_env_is_omitted(unit_env):
    unit = gateway_cli.generate_systemd_unit(system=False)

    assert 'Environment="HERMES_BUNDLED_LOCALES=' not in unit
    assert 'Environment="HERMES_OPTIONAL_MCPS=' not in unit
    assert 'Environment="HERMES_PYTHON=' not in unit


def test_skill_sources_are_not_propagated(unit_env, monkeypatch):
    """NixOS keeps the skill catalogs read-only; systemd must not pin them."""
    monkeypatch.setenv("HERMES_BUNDLED_SKILLS", "/nix/store/x/skills")
    monkeypatch.setenv("HERMES_OPTIONAL_SKILLS", "/nix/store/x/optional-skills")

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert "HERMES_BUNDLED_SKILLS=" not in unit
    assert "HERMES_OPTIONAL_SKILLS=" not in unit


def test_values_are_systemd_escaped(unit_env, monkeypatch):
    monkeypatch.setenv("HERMES_BUNDLED_PLUGINS", 'a"b%c\\d')

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert 'Environment="HERMES_BUNDLED_PLUGINS=a\\"b%%c\\\\d"' in unit


def test_newline_value_is_skipped(unit_env, monkeypatch):
    monkeypatch.setenv("HERMES_BUNDLED_PLUGINS", "before\nafter")

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert 'Environment="HERMES_BUNDLED_PLUGINS=' not in unit


def test_unlisted_hermes_env_is_not_persisted(unit_env, monkeypatch):
    monkeypatch.setenv("HERMES_SECRET_TOKEN", "do-not-persist")

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert "HERMES_SECRET_TOKEN" not in unit


def test_node_dir_is_added_to_path(unit_env, monkeypatch, tmp_path):
    node_bin = tmp_path / "node" / "bin"
    node_bin.mkdir(parents=True)
    node = node_bin / "node"
    node.write_text("", encoding="utf-8")
    monkeypatch.setenv("HERMES_NODE", str(node))

    unit = gateway_cli.generate_systemd_unit(system=False)

    assert f'Environment="HERMES_NODE={node}"' in unit
    assert f'Environment="PATH={node_bin}:' in unit


def test_extra_install_env_carries_on_disk_pointer_forward(unit_env, monkeypatch):
    unit_path = unit_env / "gw.service"
    monkeypatch.setattr(gateway_cli, "get_systemd_unit_path", lambda system=False: unit_path)
    monkeypatch.setenv("HERMES_OPTIONAL_MCPS", "/opt/hermes/optional-mcps")
    unit_path.write_text(gateway_cli.generate_systemd_unit(system=False), encoding="utf-8")
    monkeypatch.delenv("HERMES_OPTIONAL_MCPS")

    regenerated = gateway_cli.generate_systemd_unit(system=False)

    assert 'Environment="HERMES_OPTIONAL_MCPS=/opt/hermes/optional-mcps"' in regenerated


def test_system_unit_remaps_home_paths(tmp_path, unit_env, monkeypatch):
    caller_home = tmp_path / "caller"
    target_home = tmp_path / "target"
    caller_home.mkdir(exist_ok=True)
    target_home.mkdir(exist_ok=True)
    monkeypatch.setattr(Path, "home", lambda: caller_home)
    monkeypatch.setenv("HERMES_BUNDLED_LOCALES", str(caller_home / "locales"))
    monkeypatch.setattr(
        gateway_cli,
        "_system_service_identity",
        lambda _user: ("svc", "svc", str(target_home), 1001),
    )
    monkeypatch.setattr(
        gateway_cli,
        "_hermes_home_for_target_user",
        lambda _home: str(target_home),
    )

    unit = gateway_cli.generate_systemd_unit(system=True, run_as_user="svc")

    assert f'Environment="HERMES_BUNDLED_LOCALES={target_home / "locales"}"' in unit

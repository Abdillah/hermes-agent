"""Top-level config.yaml ``enable`` lets a profile opt out of existence.

A disabled profile is hidden from every listing/discovery path, omitted from gateway serving,
and resolved as missing by ``-p`` / profile APIs. Its directory is left untouched.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from hermes_cli import profiles


@pytest.fixture()
def profile_env(tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    root = tmp_path / ".hermes"
    root.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(root))
    return root


def make_profile(root: Path, name: str, config: str = "{}\n") -> Path:
    path = root / "profiles" / name
    path.mkdir(parents=True)
    (path / "config.yaml").write_text(config, encoding="utf-8")
    return path


def test_enable_false_hides_profile_from_listing_serving_and_lookup(profile_env):
    root = profile_env
    disabled = make_profile(root, "disabled", "enable: false\n")
    enabled = make_profile(root, "enabled")

    assert [p.name for p in profiles.list_profiles()] == ["default", "enabled"]
    assert profiles.list_profile_names() == ["default", "enabled"]
    assert dict(profiles.profiles_to_serve(True)) == {"default": root, "enabled": enabled}
    assert profiles.profile_exists("disabled") is False
    assert profiles.profile_exists("enabled") is True
    assert profiles.profile_is_enabled(disabled) is False
    assert profiles.profile_is_enabled(enabled) is True
    with pytest.raises(FileNotFoundError):
        profiles.resolve_profile_env("disabled")
    assert disabled.is_dir()


@pytest.mark.parametrize("template", ["$ENABLE", "${ENABLE}", "${env:ENABLE}"])
def test_enable_accepts_environment_reference(profile_env, monkeypatch, template):
    path = make_profile(profile_env, "temporary", f'enable: "{template}"\n')

    monkeypatch.setenv("ENABLE", "false")
    assert profiles.profile_is_enabled(path) is False
    assert profiles.profile_exists("temporary") is False
    assert "temporary" not in profiles.list_profile_names()

    monkeypatch.setenv("ENABLE", "true")
    assert profiles.profile_is_enabled(path) is True
    assert profiles.profile_exists("temporary") is True
    assert "temporary" in profiles.list_profile_names()

    monkeypatch.delenv("ENABLE")
    assert profiles.profile_is_enabled(path) is True
    assert profiles.profile_exists("temporary") is True


@pytest.mark.parametrize("config", ["enable: false\n", 'enable: "$DEFAULT_ENABLE"\n'])
def test_enable_false_cannot_disable_the_default_profile(profile_env, monkeypatch, config):
    monkeypatch.setenv("DEFAULT_ENABLE", "false")
    root = profile_env
    enabled = make_profile(root, "enabled")
    (root / "config.yaml").write_text(config, encoding="utf-8")

    assert [p.name for p in profiles.list_profiles()] == ["default", "enabled"]
    assert profiles.list_profile_names() == ["default", "enabled"]
    assert dict(profiles.profiles_to_serve(True)) == {"default": root, "enabled": enabled}
    assert profiles.profile_is_enabled(root) is True
    assert profiles.profile_exists("default") is True
    assert profiles.resolve_profile_env("default") == str(root)


def test_enable_change_is_picked_up_after_config_rewrite(profile_env):
    path = make_profile(profile_env, "toggle", "enable: false\n")
    assert profiles.profile_exists("toggle") is False

    path.joinpath("config.yaml").write_text("enable: true\n", encoding="utf-8")
    assert profiles.profile_exists("toggle") is True

    path.joinpath("config.yaml").write_text("enable: 0\n", encoding="utf-8")
    assert profiles.profile_exists("toggle") is False


def test_web_fallback_listing_hides_disabled_profiles(profile_env):
    from hermes_cli.web_server_profiles import _fallback_profile_dicts

    make_profile(profile_env, "disabled", "enable: false\n")
    make_profile(profile_env, "enabled")

    rows = _fallback_profile_dicts(profiles)
    assert [row["name"] for row in rows] == ["default", "enabled"]

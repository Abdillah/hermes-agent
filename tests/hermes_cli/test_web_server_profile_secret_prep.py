"""The off-loop profile secret-source pull must ignore aggregate profile selectors."""
from __future__ import annotations

import asyncio

import pytest

from hermes_cli import web_server_profiles


def _fail(name: str):
    raise AssertionError(f"{name} must not be resolved as a profile directory")


@pytest.mark.parametrize("profile", ["all", "__all__", "*"])
def test_aggregate_profile_selector_is_not_resolved_as_a_profile_dir(monkeypatch, profile):
    calls: list[str] = []

    def resolve(name: str):
        calls.append(name)
        return _fail(name)

    monkeypatch.setattr(web_server_profiles, "_resolve_profile_dir", resolve)

    asyncio.run(web_server_profiles.prepare_requested_profile_secrets(profile))
    assert calls == []

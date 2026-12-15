"""Opt-in fail-fast for recurring cron jobs (``cron.pause_after_failures``)."""

from __future__ import annotations

import pytest

from cron import jobs as cron_jobs


@pytest.fixture
def pause_after_one(monkeypatch):
    monkeypatch.setattr(
        cron_jobs, "_cron_config_number",
        lambda key, default, cast: 1 if key == "pause_after_failures" else default,
    )


def test_default_keeps_firing_after_failure(hermes_home):
    """0 (the default) preserves the keep-firing + review-nudge behavior."""
    job = cron_jobs.create_job(prompt="Flaky", schedule="every 1h")
    cron_jobs.mark_job_run(job["id"], success=False, error="timeout")

    updated = cron_jobs.get_job(job["id"])
    assert updated["enabled"] is True
    assert updated.get("state") != "paused"
    assert updated["failure_streak"] == 1


def test_first_failure_pauses_recurring_job(hermes_home, pause_after_one):
    job = cron_jobs.create_job(prompt="Flaky", schedule="every 1h")
    cron_jobs.mark_job_run(job["id"], success=False, error="HTTP 429")

    updated = cron_jobs.get_job(job["id"])
    assert updated["enabled"] is False
    assert updated["state"] == "paused"
    assert updated["failure_streak"] == 1
    assert "pause_after_failures" in updated["paused_reason"]
    assert updated["last_failure"]["detail"] == "HTTP 429"


def test_one_shot_is_never_auto_paused(hermes_home, pause_after_one):
    job = cron_jobs.create_job(prompt="Once", schedule="in 1h")
    cron_jobs.mark_job_run(job["id"], success=False, error="timeout")

    updated = cron_jobs.get_job(job["id"])
    assert updated["enabled"] is not False
    assert updated.get("state") != "paused"


def test_delivery_failure_does_not_pause(hermes_home, pause_after_one):
    job = cron_jobs.create_job(prompt="Deliver", schedule="every 1h")
    cron_jobs.mark_job_run(job["id"], success=True, delivery_error="send failed: 502")

    updated = cron_jobs.get_job(job["id"])
    assert updated["enabled"] is True
    assert updated["failure_streak"] == 0

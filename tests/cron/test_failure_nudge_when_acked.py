"""The repeated-failure review nudge must survive repeated-alert suppression."""

from __future__ import annotations

from cron import scheduler


def _job(streak: int) -> dict:
    return {
        "id": "j1",
        "name": "scout",
        "schedule": {"kind": "interval"},
        "failure_streak": streak,
        "deliver": "telegram",
    }


def test_nudge_still_delivered_for_acked_incident(monkeypatch):
    """A job that failed 38 times must show its threshold nudge even after the per-run alert
    signature was acknowledged/alerted and ordinary failure pings are suppressed."""
    monkeypatch.setattr(
        scheduler, "_upsert_incident_for_failure", lambda *a, **kw: (True, "incident-id"))

    content, *_rest = scheduler._compose_run_delivery(
        _job(3), success=False, error="HTTP 429", final_response="", output_file=None)

    assert "failed 4 runs in a row" in content
    assert "hermes cron pause scout" in content


def test_acked_incident_stays_silent_below_threshold(monkeypatch):
    monkeypatch.setattr(
        scheduler, "_upsert_incident_for_failure", lambda *a, **kw: (True, "incident-id"))

    content, *_rest = scheduler._compose_run_delivery(
        _job(0), success=False, error="HTTP 429", final_response="", output_file=None)

    assert content == ""

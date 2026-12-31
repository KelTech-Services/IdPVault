from datetime import datetime, timezone
import pytest
from app.core import scheduler, storage
from app.core.diff import diff_exports
from app.core.restore import _validate_target


def test_weekday_picker_and_deadline_agree(monkeypatch):
    monkeypatch.setattr(scheduler, "org_timezone", lambda: "UTC")
    sunday = datetime(2026, 12, 6, tzinfo=timezone.utc)
    for i, name in enumerate(["sun","mon","tue","wed","thu","fri","sat","sun"]):
        for token in [str(i), name]:
            spec = f"0 3 * * {token}"
            due = scheduler.cron_trigger(spec).get_next_fire_time(None, sunday)
            assert due.weekday() == (i - 1) % 7
            assert due.day == 6 + i % 7
    assert scheduler.backup_overdue("0 3 * * 0", sunday, sunday.replace(hour=6))
    assert scheduler._calendar_cron("0 3 * * 1-5,7") == "0 3 * * mon,tue,wed,thu,fri,sun"


def test_refusal_cannot_suggest_drift():
    old = {"groups": [{"id": "G"}]}
    refused = {"applications": [], "_unavailable": {"applications": "denied"}}
    assert diff_exports(old, refused) == diff_exports(refused, old) == {}


@pytest.mark.parametrize("counts", [None, {}, [], {"apps": True}, {"apps": -1}])
def test_unverified_fleet_counts(counts):
    with pytest.raises(storage.CoverageError):
        storage.manifest_counts({"unavailable": {}, "counts": counts})


def test_duplicate_primary_identity():
    class Adapter:
        derived_types = never_restore = set()
        def natural_key(self, rt, obj):
            return obj["slug"]
    rows = [{"pk": 1, "slug": "a"}, {"pk": "1", "slug": "b"}]
    with pytest.raises(ValueError, match="ambiguous"):
        _validate_target(Adapter(), "authentik", {"applications": rows}, {"applications": []})

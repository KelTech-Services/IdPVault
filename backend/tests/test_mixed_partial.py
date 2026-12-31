"""Mixed partial snapshots must not invent group changes."""
from unittest.mock import MagicMock

from app.core.diff import comparison_exclusions, diff_exports
from app.api import routes_backups as routes


def pair():
    old = {"apps": [{"id": "a"}], "groups": [{"id": "g"}],
           "roles": [{"id": "r", "name": "before"}], "_unavailable": {}}
    new = {"roles": [{"id": "r", "name": "before"}], "_unavailable": {"apps": "denied"}}
    return old, new


def test_partial_both_ways_and_known_empty():
    old, new = pair()
    for left, right in ((old, new), (new, old)):
        assert comparison_exclusions(left, right) == {"apps", "groups"}
        assert diff_exports(left, right) == {}
    new["roles"][0]["name"] = "after"
    assert set(diff_exports(old, new)) == {"roles"}
    assert len(diff_exports(new, old)["roles"]["changed"]) == 1
    new["groups"] = []
    assert comparison_exclusions(old, new) == {"apps"}
    assert diff_exports(old, new)["groups"]["removed"] == old["groups"]
    assert diff_exports(new, old)["groups"]["added"] == old["groups"]


def test_partial_history_and_manual(monkeypatch):
    old, new = pair()
    monkeypatch.setattr(routes, "SessionLocal", MagicMock())
    monkeypatch.setattr(routes, "require_tenant_read", lambda *args: None)
    monkeypatch.setattr(routes.crypto, "unwrap_data_key", lambda *args: b"")
    st = routes.storage
    monkeypatch.setattr(st, "list_snapshots", lambda slug: ["a", "b"])
    monkeypatch.setattr(st, "coverage_stamp", lambda slug, ts: ts)
    monkeypatch.setattr(st, "read_changes_cache", lambda *args: None)
    monkeypatch.setattr(st, "write_changes_cache", lambda *args: None)
    for first, second in ((old, new), (new, old)):
        monkeypatch.setattr(st, "read_for_diff", lambda slug, ts, key: first if ts == "a" else second)
        history = routes.snapshot_changes(1, "b", None)
        assert history["comparison_excluded"] == ["apps", "groups"]
        assert history["added"] == history["removed"] == history["changed"] == 0
        assert routes.diff(1, "a", "b", None, True) == {
            "changes": {}, "comparison_excluded": ["apps", "groups"]}
    new["groups"] = []
    assert routes.snapshot_changes(1, "b", None)["added"] == 1


def test_no_clean_alert_when_comparison_incomplete(monkeypatch):
    from app.core import alerts
    send = MagicMock()
    monkeypatch.setattr(alerts, "send_alert", send)
    for kwargs, expected in [({"first": True}, "First snapshot"),
                             ({"unknown": True}, "unknown"),
                             ({"excluded": ["groups"]}, "groups")]:
        alerts.alert_backup_completed("lab", "ts", 1, **kwargs)
        body = send.call_args.args[2]
        assert expected in body and "No changes" not in body

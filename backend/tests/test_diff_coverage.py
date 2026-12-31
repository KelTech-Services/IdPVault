"""Partial reads should not manufacture drift."""
from app.core.diff import diff_exports


def test_unknown_is_not_deleted_or_new():
    good = {"apps": [{"id": "A"}], "groups": [{"id": "G"}]}
    partial = {"apps": [], "groups": [], "_unavailable": {"apps": "denied"}}
    assert set(diff_exports(good, partial)) == {"groups"}
    assert diff_exports(good, partial)["groups"]["removed"] == good["groups"]
    assert set(diff_exports(partial, good)) == {"groups"}
    assert diff_exports(partial, good)["groups"]["added"] == good["groups"]
    assert not diff_exports(partial, partial)


def test_metadata_does_not_become_a_resource():
    assert diff_exports({"_info": "test"}, {"_unavailable": {"apps": "denied"}}) == {}
    assert diff_exports({"apps": [{"id": "A"}]}, {"apps": []})["apps"]["removed"]


def test_read_for_diff_includes_coverage_without_mutating_restore(monkeypatch):
    from app.core import storage
    source = {"apps": []}
    monkeypatch.setattr(storage, "read_snapshot", lambda *args: source)
    monkeypatch.setattr(storage, "read_manifest", lambda *args: {"unavailable": {"apps": "403"}})
    data = storage.read_for_diff("demo", "fixture", b"")
    assert data["_unavailable"] == {"apps": "403"}
    assert source == {"apps": []}


def test_unknown_coverage_is_not_empty(monkeypatch):
    import pytest
    from app.core import storage
    monkeypatch.setattr(storage, "read_snapshot", lambda *a: {"apps": []})
    for m in [None, {}, [], {"counts": {}}, {"unavailable": None}, {"unavailable": []}]:
        monkeypatch.setattr(storage, "read_manifest", lambda *a: m)
        with pytest.raises(storage.CoverageError):
            storage.read_for_diff("test", "ts", b"")
    assert storage.coverage({"unavailable": {}}) == {}


def test_stamp_invalidates_when_coverage_changes(monkeypatch):
    from app.core import storage
    manifest = {"unavailable": {}}
    monkeypatch.setattr(storage, "read_manifest", lambda *a: manifest)
    old = storage.coverage_stamp("test", "ts")
    manifest["unavailable"]["apps"] = "denied"
    assert old != storage.coverage_stamp("test", "ts")


def test_payload_missing_collection(monkeypatch):
    import pytest
    from app.core import storage
    monkeypatch.setattr(storage, "read_snapshot", lambda *a: {})
    monkeypatch.setattr(storage, "read_manifest", lambda *a: {"unavailable": {}, "counts": {"apps": 1}})
    with pytest.raises(storage.CoverageError):
        storage.read_for_diff("test", "ts", b"")


def test_overview_stamp(monkeypatch):
    from app.core import storage, livestate
    monkeypatch.setattr(storage, "list_snapshots", lambda slug: ["ts"])
    monkeypatch.setattr(storage, "read_manifest", lambda *args: {"unavailable": {}})
    summary = {"latest_snapshot": "ts", "coverage_version": 3,
               "coverage_stamp": storage.coverage_stamp("lab", "ts")}
    assert livestate.summary_current("lab", summary)
    monkeypatch.setattr(storage, "read_manifest", lambda *args: {"unavailable": {"apps": "denied"}})
    assert not livestate.summary_current("lab", summary)

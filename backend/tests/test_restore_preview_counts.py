from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from app.core import restore as engine


@pytest.mark.parametrize("destination", [None, 2])
def test_dry_run_counts_only_reviewed_changes(monkeypatch, destination):
    db = Mock()
    def tenant(model, key):
        return SimpleNamespace(id=key, provider="authentik", base_url="https://test.invalid",
                               wrapped_data_key=b"", enc_credentials=b"", slug=str(key))
    db.get.side_effect = tenant
    monkeypatch.setattr(engine, "SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(engine.crypto, "unwrap_data_key", lambda _: b"")
    monkeypatch.setattr(engine.crypto, "decrypt", lambda *_: b"")
    monkeypatch.setattr(engine.storage, "read_for_diff", lambda *_: {"apps": []})
    adapter = Mock(derived_types=set(), never_restore=set())
    adapter.export.return_value = {"apps": []}
    monkeypatch.setattr(engine, "get_adapter", lambda *_: adapter)
    rows = []
    for i in range(375):
        rows.append(dict(resource_type="apps", object_id=str(i),
                         action="identical" if i < 178 else "update",
                         managed=i in (359,360), restorable=i<=360,
                         reason="orphaned" if i>=370 else None,
                         _obj={"id": str(i)}, _live=None))
    monkeypatch.setattr(engine, "build_plan", lambda *a, **kw: rows)
    result = engine.run_restore(1, "ts", None, "dry_run", "tester", target_tenant_id=destination)
    summary = result["summary"]
    review = db.add.call_args_list[0].args[0].results["review"]["entries"]["apps"]
    assert summary["actions"] == {"identical": 178, "update": 197}
    assert summary["statuses"] == {"skipped": 183, "planned": 181, "skipped_managed": 2, "unsupported": 9}
    assert len(review) == summary["eligible"] == 181
    assert set(review) == {item["object_id"] for item in result["items"] if item["status"] == "planned"}
    assert all(not item["restorable"] for item in rows if item["managed"])
    adapter.push_object.assert_not_called()

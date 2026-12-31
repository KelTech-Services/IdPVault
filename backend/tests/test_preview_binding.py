from datetime import datetime, timezone, timedelta
from types import SimpleNamespace
import pytest
from app.core.restore import require_preview, _selected


def test_preview_binding_and_scope():
    now = datetime.now(timezone.utc)
    record = SimpleNamespace(at=now, actor="reviewer", mode="dry_run", tenant_id=2,
                             snapshot_ts="ts", results={"review": {
                                 "source": 1, "entries": {"apps": {"a": "A", "b": "B"}}}})
    args = [record, "reviewer", 1, 2, "ts", {"objects": [{"resource_type": "apps", "object_id": "a"}]}]
    current = {"source": 1, "entries": {"apps": {"a": "A"}}}
    require_preview(*args, current)
    for index, bad in [(0, None), (1, "other"), (2, 3), (3, 3), (4, "old"),
                       (5, None), (5, {"objects": []}), (5, {"resource_types": ["apps"]})]:
        trial = list(args)
        trial[index] = bad
        with pytest.raises(ValueError):
            require_preview(*trial, current)
    for bad in ({}, record.results["review"], {"source": 1, "entries": {"apps": {"a": "changed"}}}):
        with pytest.raises(ValueError):
            require_preview(*args, bad)
    record.at = now - timedelta(minutes=16)
    with pytest.raises(ValueError):
        require_preview(*args, current)
    assert not _selected({"objects": []}, "apps", "a")


def test_malformed_target_is_not_a_create():
    from app.providers.base import ProviderAdapter
    from app.core.restore import _validate_target
    adapter = SimpleNamespace(never_restore=set(), derived_types=set(),
                              natural_key=lambda rt, obj: ProviderAdapter.natural_key(None, rt, obj))
    source = {"applications": [{"pk": "app-a"}]}
    for value in ({}, [{}], [None], [{"name": "unknown"}], [{"pk": "a"}, {"pk": "a"}]):
        with pytest.raises(ValueError):
            _validate_target(adapter, "authentik", {"applications": value}, source)
    _validate_target(adapter, "authentik", {"applications": []}, source)
    _validate_target(adapter, "auth0", {"branding": {}}, {"branding": {}})

import pytest
from app.api import routes_license
from app.core import activation


@pytest.mark.parametrize("answer", [None, {}, {"ok": True}, {"ok": False, "released": True},
                                    {"ok": True, "released": False}, {"ok": True, "released": True}])
def test_release_requires_confirmation(monkeypatch, answer):
    monkeypatch.setattr(activation, "_post", lambda *args: answer)
    assert activation.deactivate_remote("fixture") is (answer == {"ok": True, "released": True})


def test_no_local_clear_when_unreachable(monkeypatch):
    def unavailable(*args):
        raise activation.ServerUnreachable()
    monkeypatch.setattr(activation, "_post", unavailable)
    monkeypatch.setattr(activation, "stored", lambda: {"kind":"activation", "key":"fixture"})
    monkeypatch.setattr(routes_license, "SessionLocal", lambda: pytest.fail("unexpected database change"))
    with pytest.raises(routes_license.HTTPException) as err:
        routes_license.clear_license(None)
    assert err.value.status_code == 502

def test_job_lifecycle(monkeypatch):
    from types import SimpleNamespace
    from app.api import routes_tenants as routes
    from app.core import scheduler, jobs
    monkeypatch.setattr(scheduler, "org_timezone", lambda: "UTC")
    tenant = SimpleNamespace(schedule_cron="0 4 * * 0", identity_schedule_cron="0 5 * * 1", identity_enabled=True)
    added, removed = {}, []
    monkeypatch.setattr(scheduler.scheduler, "add_job", lambda fn, trigger, **kw: added.update({kw["id"]:fn}))
    monkeypatch.setattr(scheduler.scheduler, "remove_job", removed.append)
    routes._sync_jobs(9, routes._job_specs(tenant, {"schedule_cron", "identity_enabled"}))
    assert added == {"backup-9": jobs.scheduled_config_backup, "identity-9": jobs.scheduled_identity_backup}
    tenant.identity_enabled=False
    routes._sync_jobs(9, routes._job_specs(tenant, {"identity_enabled"}))
    assert removed == ["identity-9"]
    tenant.schedule_cron="invalid"
    with pytest.raises(routes.HTTPException) as error:
        routes._job_specs(tenant, {"schedule_cron"})
    assert error.value.status_code == 422

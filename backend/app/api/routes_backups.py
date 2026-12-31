"""Config backups: trigger, snapshot list (with manifest metadata), compare,
per-snapshot change summary (cached), and admin-only bulk deletion."""
import os

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.core.security import require_admin, require_tenant_read, require_tenant_write

from app.core import crypto, storage
from app.core.diff import comparison_exclusions, diff_exports
from app.models.db import AuditLog, SessionLocal, Tenant

router = APIRouter(tags=["backups"])


@router.post("/tenants/{tenant_id}/backup")
def trigger_backup(tenant_id: int, request: Request) -> dict:
    from app.core import license as lic
    with SessionLocal() as db:
        require_tenant_write(request, db, tenant_id)
    if not lic.is_tenant_entitled(tenant_id):
        raise HTTPException(402, "this tenant is over your license's tenant limit - "
                                 "backups are paused for it until a license is added "
                                 "in Settings → License")
    from app.core.jobs import enqueue
    jid = enqueue("config_backup", tenant_id, request.state.user["username"])
    return {"job_id": jid, "status": "queued"}


@router.get("/tenants/{tenant_id}/snapshots")
def snapshots(tenant_id: int, request: Request, runs: int = 0) -> list[dict]:
    """Snapshot list enriched from each snapshot's plaintext manifest (no
    decryption): object totals, encrypted size, and Full-DR dump size.
    runs=1 also joins run metadata (trigger, status) and includes FAILED
    backup attempts as rows, so failures are visible on the Backups page."""
    from app.models.db import BackupRun
    with SessionLocal() as db:
        require_tenant_read(request, db, tenant_id)
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise HTTPException(404, "tenant not found")
        slug = t.slug
        run_by_ts = {}
        if runs:
            for r in (db.query(BackupRun).filter(BackupRun.tenant_id == tenant_id)
                      .order_by(BackupRun.id.desc()).limit(300)):
                run_by_ts.setdefault(r.ts, r)
    out = []
    listed = storage.list_snapshots(slug)
    for ts in listed:
        m = storage.read_manifest(slug, ts) or {}
        if not isinstance(m, dict):
            m = {}
        try:
            count = sum(storage.manifest_counts(m).values())
        except storage.CoverageError:
            count = None
        entry = {"ts": ts, "coverage_unknown": count is None,
                 "objects": count,
                 "size": m.get("size_encrypted", 0),
                 "db_dump_size": None,
                 "db_dump_status": m["db_dump"].get("status") if isinstance(m.get("db_dump"), dict) else None,
                 # Resource types the IdP refused to hand over for this
                 # snapshot ({type: reason}). Surfaced in the UI so a partial
                 # backup can never look like a complete one.
                 "unavailable": m.get("unavailable") if isinstance(m.get("unavailable"), dict) else {}}
        dump = os.path.join(storage.snapshot_dir(slug, ts), "pgdump.sql.enc")
        if os.path.exists(dump):
            entry["db_dump_size"] = os.path.getsize(dump)
        if runs:
            r = run_by_ts.get(ts)
            entry["status"] = r.status if r else "ok"
            entry["error"] = r.error if r else None
            entry["trigger"] = r.trigger if r else None
        out.append(entry)
    if runs:
        oldest = listed[0] if listed else ""
        have = set(listed)
        for ts, r in run_by_ts.items():
            if r.status == "failed" and ts not in have and ts >= oldest:
                out.append({"ts": ts, "objects": None, "size": None,
                            "db_dump_size": None, "status": "failed",
                            "error": r.error, "trigger": r.trigger})
        out.sort(key=lambda e: e["ts"])
    return out


@router.get("/tenants/{tenant_id}/snapshots/{ts}/changes")
def snapshot_changes(tenant_id: int, ts: str, request: Request) -> dict:
    """Added/removed/changed totals vs the previous snapshot. Computed once
    per pair and cached inside the snapshot dir, so lists render fast."""
    with SessionLocal() as db:
        require_tenant_read(request, db, tenant_id)
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise HTTPException(404, "tenant not found")
        slug, key = t.slug, crypto.unwrap_data_key(t.wrapped_data_key)
    snaps = storage.list_snapshots(slug)
    if ts not in snaps:
        raise HTTPException(404, "snapshot not found")
    i = snaps.index(ts)
    if i == 0:
        return {"first": True}
    prev = snaps[i - 1]
    try:
        stamps = [storage.coverage_stamp(slug, stamp) for stamp in (prev, ts)]
        cached = storage.read_changes_cache(slug, ts)
        if (cached and cached.get("prev") == prev and cached.get("coverage_version") == 3
                and cached.get("coverage_stamps") == stamps):
            return cached
        before = storage.read_for_diff(slug, prev, key)
        after = storage.read_for_diff(slug, ts, key)
    except storage.CoverageError as e:
        raise HTTPException(409, str(e)) from e
    d = diff_exports(before, after)
    out = {"prev": prev, "coverage_version": 3, "coverage_stamps": stamps,
           "comparison_excluded": sorted(comparison_exclusions(before, after)),
           "added": sum(len(x["added"]) for x in d.values()),
           "removed": sum(len(x["removed"]) for x in d.values()),
           "changed": sum(len(x["changed"]) for x in d.values())}
    storage.write_changes_cache(slug, ts, out)
    return out


class SnapshotDeleteIn(BaseModel):
    timestamps: list[str]
    password: str   # re-auth: deleting backups requires the current user's password


def _require_reauth(db, request: Request, password: str, slug: str, action: str) -> None:
    """Destructive operations re-verify the caller's password. A wrong password
    is audit-logged and rejected."""
    from app.core.security import verify_password
    from app.models.db import User
    u = db.get(User, request.state.user["id"])
    if u is None or not verify_password(password or "", u.password_hash):
        db.add(AuditLog(action=action + "_denied",
                        detail={"slug": slug, "reason": "password re-auth failed"}))
        db.commit()
        raise HTTPException(403, "password incorrect - this action requires your password")


@router.post("/tenants/{tenant_id}/snapshots/delete", dependencies=[Depends(require_admin)])
def delete_snapshots(tenant_id: int, body: SnapshotDeleteIn, request: Request) -> dict:
    """Admin-only bulk deletion of config snapshots (files incl. Full-DR dumps).
    Requires password re-auth; every deletion is audit-logged."""
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise HTTPException(404, "tenant not found")
        slug = t.slug
        _require_reauth(db, request, body.password, slug, "tenant.snapshots_delete")
        for ts in body.timestamps:
            try:
                storage._safe_ts(ts)
            except ValueError:
                raise HTTPException(422, "invalid snapshot timestamp")
        existing = set(storage.list_snapshots(slug))
        for ts in body.timestamps:
            if ts in existing:
                storage.delete_snapshot(slug, ts)
        # DB rows go for EVERY requested timestamp, not just ones with files on
        # disk - a FAILED backup has no snapshot files, its row in the list
        # comes from BackupRun, and it must be deletable too (it used to be
        # stuck in the list forever).
        from app.models.db import BackupRun, Snapshot
        row_ts = set()
        for model in (Snapshot, BackupRun):
            rows = db.query(model).filter(model.tenant_id == tenant_id,
                                          model.ts.in_(body.timestamps)).all()
            row_ts |= {r.ts for r in rows}
            for r in rows:
                db.delete(r)
        doomed = sorted(set(ts for ts in body.timestamps
                            if ts in existing or ts in row_ts))
        db.add(AuditLog(action="tenant.snapshots_delete",
                        detail={"slug": slug, "count": len(doomed),
                                "timestamps": doomed[:20]}))
        db.commit()
    return {"deleted": doomed}


@router.get("/tenants/{tenant_id}/state/summary")
def state_summary(tenant_id: int, request: Request) -> dict:
    """Cached live-state summary (counts, drift vs latest snapshot, freshness)."""
    from app.models.db import TenantState
    from app.core.livestate import summary_current
    with SessionLocal() as db:
        require_tenant_read(request, db, tenant_id)
        tenant = db.get(Tenant, tenant_id)
        if tenant is None:
            raise HTTPException(404, "tenant not found")
        st = db.get(TenantState, tenant_id)
        if (st is None or st.checked_at is None or
                not summary_current(tenant.slug, st.summary)):
            return {"available": False}
        return {"available": True, "checked_at": st.checked_at.isoformat(),
                **(st.summary or {})}


@router.post("/tenants/{tenant_id}/state/refresh")
def state_refresh(tenant_id: int, request: Request) -> dict:
    """Manual 'Refresh from provider' (debounced server-side)."""
    from app.core import livestate
    with SessionLocal() as db:
        require_tenant_read(request, db, tenant_id)
        if db.get(Tenant, tenant_id) is None:
            raise HTTPException(404, "tenant not found")
    summary = livestate.poll_tenant(tenant_id, force=True)
    if summary is None:
        raise HTTPException(402, "this tenant is over your license's tenant limit")
    from app.models.db import TenantState
    with SessionLocal() as db:
        st = db.get(TenantState, tenant_id)
        return {"available": True,
                "checked_at": st.checked_at.isoformat() if st and st.checked_at else None,
                **summary}


@router.get("/tenants/{tenant_id}/diff")
def diff(tenant_id: int, old: str, new: str, request: Request, with_coverage: bool = False) -> dict:
    """Compare any two points in time. Either side may be a snapshot timestamp
    or "current" (live provider config via the in-memory live cache)."""
    with SessionLocal() as db:
        require_tenant_read(request, db, tenant_id)
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise HTTPException(404, "tenant not found")
        key = crypto.unwrap_data_key(t.wrapped_data_key)
        slug = t.slug

    def _load(ts: str) -> dict:
        if ts == "current":
            from app.core import livestate
            return livestate.get_live_export(tenant_id, for_diff=True)
        try:
            return storage.read_for_diff(slug, ts, key)
        except FileNotFoundError:
            raise HTTPException(404, "snapshot not found")

    try:
        before, after = _load(old), _load(new)
    except storage.CoverageError as e:
        raise HTTPException(409, str(e)) from e
    excluded = sorted(comparison_exclusions(before, after))
    changes = diff_exports(before, after)
    if with_coverage:
        return {"changes": changes, "comparison_excluded": excluded}
    if excluded:
        raise HTTPException(409, "Partial comparison. Request with_coverage=true for details.")
    return changes

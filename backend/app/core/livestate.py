"""Live-state engine (v1.2 Phase 3): periodically compare each tenant's CURRENT
provider config against its latest snapshot and cache a small summary
(per-category counts + drift totals + freshness timestamp).

Good-citizen rules:
- Runs on the same serial scheduler pool as backups (never competes with them).
- Skips the provider entirely when the latest backup is fresher than the TTL
  (the snapshot IS current enough) - the summary is then derived offline.
- Manual refresh is debounced to once per minute per tenant.
- User-class objects are never polled here (config export only).

Setting: `state_poll_minutes` in Settings -> general (default 15, 0 disables).
"""
import logging
from datetime import datetime, timezone

log = logging.getLogger(__name__)

_REFRESH_DEBOUNCE_S = 60
# Used only when the operator has turned background polling OFF (0 minutes).
# "Off" means do not poll on a schedule - it does not mean re-fetch the whole
# tenant every time somebody navigates back to the Overview.
_LIVE_CACHE_FALLBACK_TTL_S = 120
_live_cache: dict[int, tuple[float, dict, dict]] = {}


def _live_ttl_s() -> int:
    """The live config cache honours `state_poll_minutes` - the same setting
    the Overview describes as "how often IdPVault compares live provider state
    against the latest backups". Set it to 30 and the provider is queried at
    most every 30 minutes, however many times you leave and return."""
    m = _ttl_minutes()
    return m * 60 if m > 0 else _LIVE_CACHE_FALLBACK_TTL_S


def get_live_export(tenant_id: int, force: bool = False, *, for_diff: bool = False) -> dict:
    """Current provider config for Explorer's "Current (live)" view. Cached in
    memory for the configured interval so navigating away and back does not
    re-query the provider; plaintext config never touches the database."""
    import time as _t
    from app.core import crypto
    from app.models.db import SessionLocal, Tenant
    from app.providers import get_adapter
    hit = _live_cache.get(tenant_id)
    if hit and not force and _t.monotonic() - hit[0] < _live_ttl_s():
        return {**hit[1], "_unavailable": hit[2]} if for_diff else hit[1]
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise ValueError("tenant not found")
        key = crypto.unwrap_data_key(t.wrapped_data_key)
        creds = crypto.decrypt(t.enc_credentials, key).decode()
        adapter = get_adapter(t.provider, t.base_url, creds)
    from app.providers.base import split_unavailable
    export, _unavail = split_unavailable(adapter.export())
    _live_cache[tenant_id] = (_t.monotonic(), export, _unavail)
    return {**export, "_unavailable": _unavail} if for_diff else export


def _ttl_minutes() -> int:
    from app.models.db import SessionLocal, Setting
    try:
        with SessionLocal() as db:
            row = db.get(Setting, "general")
            v = (dict(row.value) if row else {}).get("state_poll_minutes")
        v = int(v) if v is not None else 15
        return max(0, v)
    except Exception:
        return 15


def _snap_dt(ts: str) -> datetime | None:
    try:
        return datetime.strptime(ts, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def summary_current(slug, summary):
    from app.core import storage
    if not summary or summary.get("coverage_version") != 3:
        return False
    latest = summary.get("latest_snapshot")
    if not latest:
        return not storage.list_snapshots(slug)
    try:
        return (storage.list_snapshots(slug)[-1:] == [latest] and
                summary.get("coverage_stamp") == storage.coverage_stamp(slug, latest))
    except storage.CoverageError:
        return False


def poll_tenant(tenant_id: int, force: bool = False) -> dict | None:
    """Refresh one tenant's live-state summary. Returns the summary, or the
    cached one when fresh enough / debounced. None if the tenant is gone or
    not entitled."""
    from app.core import crypto, storage
    from app.core import license as lic
    from app.core.diff import comparison_exclusions, diff_exports
    from app.models.db import SessionLocal, Tenant, TenantState
    from app.providers import get_adapter

    if not lic.is_tenant_entitled(tenant_id):
        return None
    now = datetime.now(timezone.utc)
    ttl_s = _ttl_minutes() * 60
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            return None
        st = db.get(TenantState, tenant_id)
        if st is not None and st.checked_at is not None and summary_current(t.slug, st.summary):
            age = (now - st.checked_at).total_seconds()
            if not force and ttl_s and age < ttl_s:
                return st.summary            # fresh enough, no provider hit
            if force and age < _REFRESH_DEBOUNCE_S:
                return st.summary            # debounce manual refresh
        key = crypto.unwrap_data_key(t.wrapped_data_key)
        creds = crypto.decrypt(t.enc_credentials, key).decode()
        slug, provider, base_url = t.slug, t.provider, t.base_url
        identity_on = bool(t.identity_enabled)
        prev_identity = (st.summary or {}).get("identity") if st is not None else None

    snaps = storage.list_snapshots(slug)
    latest = snaps[-1] if snaps else None

    # Fresh backup = snapshot is current enough; derive the summary offline.
    if latest and not force:
        dt = _snap_dt(latest)
        if dt is not None and (now - dt).total_seconds() < max(ttl_s, _REFRESH_DEBOUNCE_S):
            m = storage.read_manifest(slug, latest)
            if not isinstance(m, dict):
                m = {}
            summary = {"source": "snapshot", "latest_snapshot": latest,
                       "counts": m.get("counts") or {}, "categories": {},
                       # Carry the snapshot's refused types forward: a summary
                       # derived from a partial snapshot is itself partial.
                       "unavailable": m.get("unavailable") or {},
                       "drift": {"added": 0, "removed": 0, "changed": 0}}
            try:
                storage.read_for_diff(slug, latest, key)
            except (storage.CoverageError, FileNotFoundError):
                summary.update(coverage_unknown=True, drift=None, unavailable={}, counts={})
            summary["identity"] = _identity_section(
                slug, provider, base_url, creds, key, identity_on, prev_identity, force)
            _store(tenant_id, now, summary)
            return summary

    adapter = get_adapter(provider, base_url, creds)
    from app.providers.base import split_unavailable
    # Strip BEFORE counting or diffing: a live export carrying the metadata key
    # would diff against a stored snapshot as a phantom added resource type.
    live, unavailable = split_unavailable(adapter.export())
    # Same export the Explorer's live view needs. Without this the Overview
    # cost two full provider exports: one here for the drift summary and
    # another seconds later for the category rail.
    import time as _t
    _live_cache[tenant_id] = (_t.monotonic(), live, unavailable)
    counts = {k: len(v) for k, v in live.items()}
    summary = {"source": "live", "latest_snapshot": latest,
               "counts": counts, "unavailable": unavailable, "categories": {},
               "drift": {"added": 0, "removed": 0, "changed": 0} if latest else None}
    if latest:
        try:
            base = storage.read_for_diff(slug, latest, key)
        except storage.CoverageError:
            summary.update(coverage_unknown=True, drift=None, categories={})
            base = None
    if latest and base is not None:
        current = {**live, "_unavailable": unavailable}
        summary["comparison_excluded"] = sorted(comparison_exclusions(base, current))
        d = diff_exports(base, current)
        summary["categories"] = {
            rt: {"added": len(x["added"]), "removed": len(x["removed"]),
                 "changed": len(x["changed"])}
            for rt, x in d.items()}
        summary["drift"] = {
            "added": sum(len(x["added"]) for x in d.values()),
            "removed": sum(len(x["removed"]) for x in d.values()),
            "changed": sum(len(x["changed"]) for x in d.values())}
    summary["identity"] = _identity_section(
        slug, provider, base_url, creds, key, identity_on, prev_identity, force)
    _store(tenant_id, datetime.now(timezone.utc), summary)
    log.info("live-state poll tenant=%s source=%s drift=%s", slug,
             summary["source"], summary.get("drift"))
    return summary


def _identity_section(slug: str, provider: str, base_url: str, creds: str,
                      key: bytes, identity_on: bool, prev: dict | None,
                      force: bool) -> dict | None:
    """Users & Access drift vs the latest Users & Access snapshot. Identity is
    the rate-limited API surface (Okta rate limits, Auth0 export caps), so this
    refreshes on the SLOWER users-cache cadence (`state_users_cache_minutes`,
    default 60), never the 15-minute config sweep. Shortcuts, in order: feature
    off/unlicensed -> None (card hidden); recent Users & Access backup -> drift
    is 0 by definition, no provider hit; cached section still fresh -> reuse it.
    On a live-fetch failure the previous section is kept rather than erased."""
    from app.core import storage
    from app.core import license as lic
    if not identity_on or not lic.has_feature("identity"):
        return None
    now = datetime.now(timezone.utc)
    snaps = storage.list_identity_snapshots(slug)
    latest = snaps[-1] if snaps else None
    if latest is None:
        return {"latest_snapshot": None, "source": "none", "drift": None,
                "checked_at": now.isoformat()}
    ttl_s = _users_cache_ttl_s()
    dt = _snap_dt(latest)
    if not force and dt is not None and (now - dt).total_seconds() < ttl_s:
        return {"latest_snapshot": latest, "source": "snapshot",
                "checked_at": now.isoformat(),
                "drift": {"added": 0, "removed": 0, "changed": 0}}
    if not force and prev and prev.get("checked_at"):
        try:
            age = (now - datetime.fromisoformat(prev["checked_at"])).total_seconds()
            if age < ttl_s:
                return prev
        except (ValueError, TypeError):
            pass
    try:
        from app.core.identity import diff_identities
        from app.providers import get_adapter
        live = get_adapter(provider, base_url, creds).export_identities()
        base = storage.read_identities(slug, latest, key)
        d = diff_identities(base, live) or {}
        return {"latest_snapshot": latest, "source": "live",
                "checked_at": datetime.now(timezone.utc).isoformat(),
                "drift": {"added": sum(len(x.get("added") or []) for x in d.values()),
                          "removed": sum(len(x.get("removed") or []) for x in d.values()),
                          "changed": sum(len(x.get("changed") or []) for x in d.values())}}
    except Exception:
        log.warning("identity live-state check failed tenant=%s", slug, exc_info=True)
        return prev


def refresh_identity_section(tenant_id: int) -> dict | None:
    """Recompute the Users & Access drift section from the warm live-identity
    cache (call right after get_live_identity) and patch it into tenant_state,
    so a manual Refresh Users also updates the Overview card at no extra API
    cost. Returns the new section, or None when there is nothing to compute."""
    from app.core import crypto, storage
    from app.core.identity import diff_identities
    from app.models.db import SessionLocal, Tenant, TenantState
    live = live_identity_cached(tenant_id)
    if live is None:
        return None
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None or not t.identity_enabled:
            return None
        key = crypto.unwrap_data_key(t.wrapped_data_key)
        slug = t.slug
    snaps = storage.list_identity_snapshots(slug)
    if not snaps:
        return None
    try:
        base = storage.read_identities(slug, snaps[-1], key)
        d = diff_identities(base, live) or {}
    except Exception:
        log.warning("identity section refresh failed tenant=%s", slug, exc_info=True)
        return None
    section = {"latest_snapshot": snaps[-1], "source": "live",
               "checked_at": datetime.now(timezone.utc).isoformat(),
               "drift": {"added": sum(len(x.get("added") or []) for x in d.values()),
                         "removed": sum(len(x.get("removed") or []) for x in d.values()),
                         "changed": sum(len(x.get("changed") or []) for x in d.values())}}
    with SessionLocal() as db:
        st = db.get(TenantState, tenant_id)
        if st is not None and st.summary:
            s = dict(st.summary)
            s["identity"] = section
            st.summary = s
            db.commit()
    return section


def note_identity_backup(tenant_id: int, ts: str) -> None:
    """A Users & Access backup just captured live identity state, so identity
    drift is zero by definition. Patch the cached section immediately - the
    Overview card reflects the backup without waiting for the next sweep."""
    from app.models.db import SessionLocal, TenantState
    with SessionLocal() as db:
        st = db.get(TenantState, tenant_id)
        if st is None or not st.summary:
            return  # no cached summary yet; the next sweep builds one
        s = dict(st.summary)
        s["identity"] = {"latest_snapshot": ts, "source": "snapshot",
                         "checked_at": datetime.now(timezone.utc).isoformat(),
                         "drift": {"added": 0, "removed": 0, "changed": 0}}
        st.summary = s
        db.commit()


def note_backup(tenant_id: int, manifest: dict) -> None:
    """A backup just captured live state, so drift is zero by definition.
    Update the cached summary immediately - the UI reflects the backup without
    waiting for the next poll interval."""
    summary = {"source": "snapshot", "latest_snapshot": manifest.get("timestamp"),
               "counts": manifest.get("counts") or {}, "categories": {},
               "drift": {"added": 0, "removed": 0, "changed": 0}}
    if isinstance(manifest.get("unavailable"), dict):
        summary["unavailable"] = manifest["unavailable"]
    else:
        summary.update(coverage_unknown=True, drift=None)
    from app.models.db import SessionLocal, TenantState
    with SessionLocal() as db:      # carry the identity section over unchanged
        st = db.get(TenantState, tenant_id)
        if st is not None and st.summary and st.summary.get("identity"):
            summary["identity"] = st.summary["identity"]
    _store(tenant_id, datetime.now(timezone.utc), summary)


def _store(tenant_id: int, checked_at: datetime, summary: dict) -> None:
    from app.core import storage
    summary["coverage_version"] = 3
    if summary.get("unavailable") or summary.get("comparison_excluded"):
        summary["comparison_excluded"] = sorted(set(summary.get("comparison_excluded") or [])
                                                | set(summary.get("unavailable") or {}))
        summary["partial_drift"] = summary.get("drift")
        summary["drift"] = None
    from app.models.db import SessionLocal, TenantState, Tenant
    with SessionLocal() as db:
        if summary.get("latest_snapshot"):
            try:
                summary["coverage_stamp"] = storage.coverage_stamp(
                    db.get(Tenant, tenant_id).slug, summary["latest_snapshot"])
            except storage.CoverageError:
                summary.update(coverage_unknown=True, drift=None)
        st = db.get(TenantState, tenant_id)
        if st is None:
            st = TenantState(tenant_id=tenant_id)
            db.add(st)
        st.checked_at = checked_at
        st.summary = summary
        db.commit()


def sweep() -> None:
    """Scheduler entry point: refresh every tenant whose summary is stale."""
    ttl = _ttl_minutes()
    if ttl <= 0:
        return
    from app.models.db import SessionLocal, Tenant, TenantState
    with SessionLocal() as db:
        ids = [t.id for t in db.query(Tenant).all()]
        checked = {s.tenant_id: s.checked_at for s in db.query(TenantState).all()}
    now = datetime.now(timezone.utc)
    for tid in ids:
        ca = checked.get(tid)
        if ca is not None and (now - ca).total_seconds() < ttl * 60:
            continue
        try:
            poll_tenant(tid)
        except Exception:
            log.warning("live-state poll failed tenant=%s", tid, exc_info=True)


# ---- live user directory (v1.2 Live State users) ----
# Users are the rate-limited API surface (Okta rate limits, Auth0 export caps),
# so this fetch is LAZY: only when the Users category is opened or manually
# refreshed. Cached in RAM only - user data never touches the database here.
_ID_REFRESH_DEBOUNCE_S = 60
_live_id_cache: dict[int, tuple[float, dict]] = {}


def _users_cache_ttl_s() -> int:
    """Setting `state_users_cache_minutes` (default 60, minimum 5)."""
    from app.models.db import SessionLocal, Setting
    try:
        with SessionLocal() as db:
            row = db.get(Setting, "general")
            v = (dict(row.value) if row else {}).get("state_users_cache_minutes")
        v = int(v) if v is not None else 60
        return max(5, v) * 60
    except Exception:
        return 3600


def live_identity_cached(tenant_id: int) -> dict | None:
    """Warm cache hit or None - never triggers a provider fetch."""
    import time as _t
    hit = _live_id_cache.get(tenant_id)
    if hit and _t.monotonic() - hit[0] < _users_cache_ttl_s():
        return hit[1]
    return None


def get_live_identity(tenant_id: int, force: bool = False) -> dict:
    """Current provider user directory. force=True bypasses the TTL but is
    still debounced so a refresh button cannot hammer the user APIs."""
    import time as _t
    from app.core import crypto
    from app.models.db import SessionLocal, Tenant
    from app.providers import get_adapter
    hit = _live_id_cache.get(tenant_id)
    if hit:
        age = _t.monotonic() - hit[0]
        if (not force and age < _users_cache_ttl_s()) or (force and age < _ID_REFRESH_DEBOUNCE_S):
            return hit[1]
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise ValueError("tenant not found")
        key = crypto.unwrap_data_key(t.wrapped_data_key)
        creds = crypto.decrypt(t.enc_credentials, key).decode()
        adapter = get_adapter(t.provider, t.base_url, creds)
    data = adapter.export_identities()
    _live_id_cache[tenant_id] = (_t.monotonic(), data)
    return data

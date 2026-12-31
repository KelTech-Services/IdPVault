"""APScheduler wiring: one cron job per tenant, plus on-demand runs."""
import logging
import os
import time
from datetime import datetime, timezone

from apscheduler.executors.pool import ThreadPoolExecutor
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

log = logging.getLogger(__name__)
# Backups queue and run one at a time by default so modest hosts are never
# overloaded by same-time schedules; hosts with headroom can raise
# IDPVAULT_BACKUP_WORKERS. Same-tenant runs never overlap regardless
# (APScheduler max_instances=1 per job).
_WORKERS = max(1, int(os.environ.get("IDPVAULT_BACKUP_WORKERS", "1")))
scheduler = BackgroundScheduler(
    timezone="UTC",
    executors={"default": ThreadPoolExecutor(_WORKERS)},
    job_defaults={"coalesce": True, "misfire_grace_time": 3600},
)


def org_timezone() -> str:
    """IANA timezone that tenant cron schedules are interpreted in (Settings ->
    org timezone; default UTC). Snapshot names/storage stay UTC regardless."""
    try:
        from zoneinfo import ZoneInfo

        from app.models.db import SessionLocal, Setting
        with SessionLocal() as db:
            row = db.get(Setting, "general")
            tz = (dict(row.value) if row else {}).get("org_timezone") or "UTC"
        ZoneInfo(tz)  # validate; fall back to UTC on bad values
        return tz
    except Exception:
        return "UTC"


def _calendar_cron(expr: str) -> str:
    """Translate standard cron weekdays (0/7 Sunday) to APScheduler names.
    Existing picker values remain unchanged in storage. Preserve named fields.
    """
    import re
    fields = expr.split()
    if len(fields) != 5 or fields[4] == "*":
        return expr
    names = ("sun", "mon", "tue", "wed", "thu", "fri", "sat", "sun")
    days = []
    for part in fields[4].split(","):
        match = re.fullmatch(r"(\*|[0-7])(?:-([0-7]))?(?:/([1-7]))?", part)
        if not match:
            if not re.fullmatch(r"[a-zA-Z]{3}(?:-[a-zA-Z]{3})?", part):
                raise ValueError("Invalid cron weekday")
            days.append(part)
            continue
        start, end, step = match.groups()
        first = 0 if start == "*" else int(start)
        last = int(end) if end else (6 if start == "*" or step else first)
        if last < first or (start == "*" and end):
            raise ValueError("Invalid cron weekday range")
        days.extend(names[i] for i in range(first, last + 1, int(step or 1)))
    fields[4] = ",".join(dict.fromkeys(days))
    return " ".join(fields)


def cron_trigger(expr: str) -> CronTrigger:
    """Cron trigger evaluated in the org timezone (DST-correct)."""
    return CronTrigger.from_crontab(_calendar_cron(expr), timezone=org_timezone())


def reconcile_snapshot_rows() -> None:
    """Boot reconcile: drop Snapshot / IdentitySnapshot DB rows whose files are
    no longer on disk. Deletes and prunes were disk-only before v1.2.9, so
    long-lived installs carry orphaned rows that inflate the dashboard storage
    stat and list unrestorable Users & Access snapshots. Failed identity rows
    are kept - they never had files and are wanted history."""
    from app.core import storage
    from app.models.db import IdentitySnapshot, SessionLocal, Snapshot, Tenant
    removed = 0
    with SessionLocal() as db:
        for t in db.query(Tenant).all():
            disk = set(storage.list_snapshots(t.slug))
            for r in db.query(Snapshot).filter(Snapshot.tenant_id == t.id).all():
                if r.ts not in disk:
                    db.delete(r); removed += 1
            idisk = set(storage.list_identity_snapshots(t.slug))
            for r in db.query(IdentitySnapshot).filter(
                    IdentitySnapshot.tenant_id == t.id,
                    IdentitySnapshot.status == "ok").all():
                if r.ts not in idisk:
                    db.delete(r); removed += 1
        db.commit()
    if removed:
        log.info("reconciled %s orphaned snapshot row(s) against disk", removed)


def load_tenant_jobs() -> None:
    """(Re-)register cron backup jobs for all tenants with a schedule set.
    Safe to call again after settings changes (replace_existing)."""
    from app.models.db import SessionLocal, Tenant

    scheduler.add_job(health_check, CronTrigger.from_crontab("30 0 * * *"), id="health-check", replace_existing=True)
    # Daily entitlement refresh (activation-kind licenses only; Community,
    # legacy, and offline-file installs return instantly with zero network).
    from app.core.activation import refresh as license_refresh
    scheduler.add_job(license_refresh, CronTrigger.from_crontab("15 1 * * *"),
                      id="license-refresh", replace_existing=True)
    from apscheduler.triggers.interval import IntervalTrigger
    from app.core.livestate import sweep as livestate_sweep
    # Live-state sweep shares the serial pool with backups; the TTL check inside
    # keeps actual provider polls at the configured cadence.
    scheduler.add_job(livestate_sweep, IntervalTrigger(minutes=5),
                      id="live-state-sweep", replace_existing=True)
    with SessionLocal() as db:
        from app.core.jobs import scheduled_config_backup, scheduled_identity_backup
        for t in db.query(Tenant).filter(Tenant.schedule_cron.isnot(None)).all():
            scheduler.add_job(scheduled_config_backup, cron_trigger(t.schedule_cron),
                              args=[t.id], id=f"backup-{t.id}", replace_existing=True)
            log.info("scheduled config backup tenant=%s cron=%s tz=%s", t.slug, t.schedule_cron, org_timezone())
        for t in db.query(Tenant).filter(Tenant.identity_enabled == True,  # noqa: E712
                                         Tenant.identity_schedule_cron.isnot(None)).all():
            scheduler.add_job(scheduled_identity_backup, cron_trigger(t.identity_schedule_cron),
                              args=[t.id], id=f"identity-{t.id}", replace_existing=True)
            log.info("scheduled identity backup tenant=%s cron=%s", t.slug, t.identity_schedule_cron)


def run_backup(tenant_id: int, trigger: str = "scheduled", job_id: int | None = None) -> dict:
    """Full backup pass for one tenant. Called by cron or the API.
    Always records a BackupRun row (ok or failed); emits Event rows on drift."""
    from app.core import crypto, storage
    from app.core.diff import comparison_exclusions, diff_exports
    from app.core.events import extract_events
    from app.models.db import BackupRun, SessionLocal, Snapshot, Tenant
    from app.providers import get_adapter

    started = time.monotonic()
    from app.core import license as lic
    if not lic.is_tenant_entitled(tenant_id):
        log.warning("backup skipped tenant=%s - over the license tenant limit", tenant_id)
        return {"manifest": None, "drift": None, "skipped": "license"}
    with SessionLocal() as db:
        t = db.get(Tenant, tenant_id)
        if t is None:
            raise ValueError(f"tenant {tenant_id} not found")
        try:
            data_key = crypto.unwrap_data_key(t.wrapped_data_key)
            creds = crypto.decrypt(t.enc_credentials, data_key).decode()
            adapter = get_adapter(t.provider, t.base_url, creds)

            stop_progress = None
            if job_id is not None:
                from app.core.jobs import sampler
                stop_progress = sampler(adapter, job_id)  # config backups: live call count, no total
            try:
                export = adapter.export()
            finally:
                if stop_progress:
                    stop_progress()
            manifest = storage.write_snapshot(t.slug, data_key, export)

            manifest["db_dump"] = None
            if t.enc_db_url:
                try:
                    from app.core.dbdump import pg_dump
                    db_url = crypto.decrypt(t.enc_db_url, data_key).decode()
                    size = storage.write_dbdump(t.slug, manifest["timestamp"], data_key,
                                                pg_dump(db_url, exclude_events=bool(t.db_dump_exclude_events)))
                    manifest["db_dump"] = {"status": "ok", "size_encrypted": size}
                except Exception as de:
                    # exception text goes to logs only; API/manifest gets a generic marker
                    manifest["db_dump"] = {"status": "failed",
                                           "error": "pg_dump failed - see server logs"}
                    log.warning("pg_dump failed tenant=%s: %s", t.slug, de)
                    try:   # Full-DR is configured but broken - that must never be silent
                        from app.core.alerts import send_alert
                        send_alert("backup_failed", f"Full-DR dump FAILED - {t.name}",
                                   "The config backup itself succeeded, but the Full-DR "
                                   "database dump did not run. This snapshot has NO dump. "
                                   "Check the Full-DR Postgres URL in the tenant settings - "
                                   "if the password contains special characters they must "
                                   "be URL-encoded (@ becomes %40).",
                                   {"Tenant": t.name, "Snapshot": manifest["timestamp"]})
                    except Exception:
                        log.warning("full-DR failure alert failed tenant=%s", t.slug)
                # persist the outcome - the manifest file was written BEFORE the
                # dump ran, and the UI reads the file, not this dict
                storage.update_manifest(t.slug, manifest["timestamp"],
                                        {"db_dump": manifest["db_dump"]})

            prev = storage.list_snapshots(t.slug)
            drift = None
            if len(prev) >= 2:
                try:
                    old = storage.read_for_diff(t.slug, prev[-2], data_key)
                    manifest["comparison_excluded"] = sorted(comparison_exclusions(old, export))
                    drift = diff_exports(old, export) or None
                except storage.CoverageError:
                    log.warning("Backup saved; previous coverage unknown tenant=%s", t.slug)
                    manifest["comparison_unknown"] = True
                    storage.update_manifest(t.slug, manifest["timestamp"], {"comparison_unknown": True})

            if drift:
                for ev in extract_events(t.id, manifest["timestamp"], drift):
                    db.add(ev)
            db.add(Snapshot(tenant_id=t.id, ts=manifest["timestamp"],
                            counts=manifest["counts"], size=manifest["size_encrypted"],
                            drift=bool(drift)))
            db.add(BackupRun(tenant_id=t.id, ts=manifest["timestamp"], status="ok",
                             trigger=trigger,
                             duration_ms=int((time.monotonic() - started) * 1000)))
            if t.retention_keep:
                pruned = storage.prune(t.slug, t.retention_keep)
                if pruned:   # keep DB rows in step with disk
                    db.query(Snapshot).filter(Snapshot.tenant_id == t.id,
                                              Snapshot.ts.in_(pruned)).delete()
            db.commit()
            log.info("backup done tenant=%s ts=%s drift=%s", t.slug, manifest["timestamp"], bool(drift))
            try:
                from app.core import livestate
                livestate.note_backup(t.id, manifest)
            except Exception:
                log.debug("post-backup live-state refresh failed", exc_info=True)
            from app.core.alerts import alert_backup_completed
            alert_backup_completed(t.name, manifest["timestamp"],
                                   sum(manifest["counts"].values()), drift,
                                   excluded=manifest.get("comparison_excluded") or manifest.get("unavailable"),
                                   unknown=manifest.get("comparison_unknown"), first=len(prev) < 2)
            return {"manifest": manifest, "drift": drift}
        except Exception as e:
            db.rollback()
            db.add(BackupRun(tenant_id=tenant_id,
                             ts=datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
                             status="failed", error=str(e)[:490], trigger=trigger,
                             duration_ms=int((time.monotonic() - started) * 1000)))
            db.commit()
            log.exception("backup failed tenant=%s", tenant_id)
            from app.core.alerts import alert_failure
            alert_failure(t.name, str(e)[:490])
            raise


def backup_overdue(cron, last_at, now, hours=None, tz="UTC"):
    """Use the explicit age limit, otherwise the next scheduled run plus grace."""
    from datetime import timedelta, timezone
    if not cron:
        return False
    if not last_at:
        return True
    if not last_at.tzinfo:
        last_at = last_at.replace(tzinfo=timezone.utc)
    try:
        limit = int(hours or 0)
    except (ValueError, TypeError):
        limit = 0
    if limit > 0:
        return now > last_at + timedelta(hours=limit)
    try:
        trigger = CronTrigger.from_crontab(_calendar_cron(cron), timezone=tz)
        due = trigger.get_next_fire_time(None, last_at + timedelta(seconds=1))
    except (ValueError, TypeError):
        return True
    return not due or now > due.astimezone(timezone.utc) + timedelta(hours=2)


def health_check() -> None:
    # Daily self-health: alert if a scheduled tenant has no recent successful backup.
    from datetime import datetime, timezone
    from app.core.alerts import alert_stale
    from app.models.db import BackupRun, SessionLocal, Setting, Tenant
    with SessionLocal() as db:
        row = db.get(Setting, "general")
        max_h = row.value.get("stale_backup_hours") if row else None
        zone = org_timezone()
        now = datetime.now(timezone.utc)
        for t in db.query(Tenant).filter(Tenant.schedule_cron.isnot(None)).all():
            q = db.query(BackupRun).filter(BackupRun.tenant_id == t.id, BackupRun.status == "ok")
            last = q.order_by(BackupRun.id.desc()).first()
            age_h = (now - last.at).total_seconds() / 3600 if last else 1000000.0
            if backup_overdue(t.schedule_cron, last.at if last else None, now, max_h, zone):
                log.warning("stale backup tenant=%s age=%.0fh", t.slug, age_h)
                alert_stale(t.name, age_h)

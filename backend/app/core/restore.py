"""Restore engine: plan (dry-run) and apply, dependency-ordered, per-object reporting.

Dry-run is provider-agnostic: it compares snapshot objects against a fresh live
export. Apply pushes objects back through the provider adapter. Restore ordering and
the never-restore set come from the adapter; adapters without push_object land in the
report as unsupported.
"""
import json
import hashlib
from datetime import datetime, timezone, timedelta

from app.core import crypto, storage
from app.core.diff import normalize
from app.core.events import _name as obj_name
from app.models.db import AuditLog, RestoreRun, SessionLocal, Tenant
from app.providers import get_adapter

def _order_key(rtype: str, order: list):
    return (order.index(rtype), "") if rtype in order else (len(order), rtype)


def _selected(selection: dict | None, rtype: str, oid: str) -> bool:
    if not selection:
        return True
    rtypes = selection.get("resource_types")
    objects = selection.get("objects")
    if objects is not None:
        return any(o.get("resource_type") == rtype and str(o.get("object_id")) == oid
                   for o in objects)
    if rtypes is not None:
        return rtype in rtypes
    return True


def build_plan(snap_export: dict, live_export: dict, selection: dict | None,
               adapter, id_match: bool = True) -> list[dict]:
    items = []
    for rtype in sorted(snap_export.keys(), key=lambda rt: _order_key(rt, adapter.restore_order)):
        # never_restore types stay VISIBLE when they differ from live (so a deleted
        # app is seen, marked unsupported) — they're just not auto-restorable.
        if rtype in adapter.derived_types:
            continue  # server-regenerated side-effects — never restore work
        unsupported = rtype in adapter.never_restore
        # HYBRID matching: internal id first (a renamed object still matches its
        # own id), then natural key (a deleted+recreated object with a NEW id
        # matches by slug/name/label — prevents duplicate creates on re-restore).
        # id_match=False for CLONES: ids from two different instances never
        # correspond — uuid pks simply miss, but Authentik's sequential integer
        # provider pks COLLIDE, so the snapshot's "Meridian" (pk 40) would
        # id-match whatever unrelated provider sits at pk 40 in the target and
        # the "update" would overwrite it. Cross-tenant matching is by natural
        # key ONLY.
        from app.providers.base import ProviderAdapter as _Base
        live_list = live_export.get(rtype) or []
        if isinstance(live_list, dict):
            live_list = [live_list]
        live_by_id = ({_Base.natural_key(adapter, rtype, o): o for o in live_list}
                      if id_match else {})
        live_by_nk = {adapter.natural_key(rtype, o): o for o in live_list}
        objects = snap_export.get(rtype) or []
        for obj in ([objects] if isinstance(objects, dict) else objects):
            key = adapter.natural_key(rtype, obj)
            if not _selected(selection, rtype, key):
                continue
            live = ((live_by_id.get(_Base.natural_key(adapter, rtype, obj)) if id_match else None)
                    or live_by_nk.get(key))
            if live is None:
                action, fields = "create", []
            else:
                n_obj = normalize(adapter.compare_form(rtype, obj))
                n_live = normalize(adapter.compare_form(rtype, live))
                fields = sorted(k for k in set(n_obj) | set(n_live)
                                if json.dumps(n_obj.get(k), sort_keys=True, default=str)
                                != json.dumps(n_live.get(k), sort_keys=True, default=str))
                action = "update" if fields else "identical"
            if unsupported and action == "identical":
                continue  # unchanged unsupported objects would just be noise
            reason = None
            if not unsupported and action != "identical":
                reason = adapter.unrestorable_reason(rtype, obj)
            field_changes = []
            if action == "update":
                from app.core.identity import _fmt_val
                field_changes = [{"field": f, "live": _fmt_val(n_live.get(f)),
                                  "snap": _fmt_val(n_obj.get(f))} for f in fields[:30]]
            items.append({"resource_type": rtype, "object_id": key,
                          "object_name": obj_name(obj), "action": action,
                          "changed_fields": fields[:30],
                          "field_changes": field_changes,
                          "managed": bool(obj.get("managed")),
                          "restorable": not unsupported and reason is None,
                          "reason": reason,
                          "source_id": _Base.natural_key(adapter, rtype, obj),
                          "_obj": obj, "_live": live})
    return items


def _validate_target(adapter, provider, live, snap):
    if not isinstance(live, dict):
        raise ValueError("Target returned no readable configuration.")
    from app.providers.base import ProviderAdapter
    for rt, rows in live.items():
        if rt not in snap or rt in adapter.derived_types or rt in adapter.never_restore:
            continue
        if provider == "auth0" and rt in ("tenant_settings", "branding"):
            continue
        if not isinstance(rows, list):
            raise ValueError(f"Invalid target collection: {rt}. Preview again after refreshing.")
        seen, provider_ids = set(), set()
        for obj in rows:
            if not isinstance(obj, dict) or not obj:
                raise ValueError(f"Invalid target record in {rt}. Check provider access.")
            identity = ProviderAdapter.natural_key(adapter, rt, obj)
            key = adapter.natural_key(rt, obj)
            if not identity.strip() or not key or key in seen or identity in provider_ids:
                raise ValueError(f"Missing or ambiguous target identity in {rt}.")
            seen.add(key)
            provider_ids.add(identity)


def _review(plan, source_id, target, adapter):
    """Bind a review to the actual source objects and normalized target state."""
    entries = {}
    for item in plan:
        if (not item["restorable"] or item["managed"]
                or item["action"] not in ("create", "update")):
            continue
        rt, key, live = item["resource_type"], item["object_id"], item["_live"]
        if not key or key in entries.setdefault(rt, {}):
            raise ValueError("Missing or ambiguous restore identity. Check the snapshot.")
        from app.providers.base import ProviderAdapter
        target_state = None if live is None else [
            ProviderAdapter.natural_key(adapter, rt, live),
            normalize(adapter.compare_form(rt, live))]
        raw = json.dumps([target.provider, target.base_url, item["action"],
                          item["_obj"], target_state], sort_keys=True, default=str)
        entries[rt][key] = hashlib.sha256(raw.encode()).hexdigest()
    return {"source": source_id, "entries": entries}


def require_preview(run, actor, source_id, target_id, ts, selection, current=None):
    stale = "Restore preview expired or changed. Run a new preview."
    if (not run or run.mode != "dry_run" or run.actor != actor
            or run.tenant_id != target_id or run.snapshot_ts != ts):
        raise ValueError(stale)
    at = run.at if run.at.tzinfo else run.at.replace(tzinfo=timezone.utc)
    saved = (run.results or {}).get("review") or {}
    if (saved.get("source") != source_id or
            not timedelta(0) <= datetime.now(timezone.utc) - at <= timedelta(minutes=15)):
        raise ValueError(stale)
    objects = (selection or {}).get("objects")
    if not objects or selection.get("resource_types"):
        raise ValueError("Select the specific changes reviewed in the preview.")
    expected = {}
    for obj in objects:
        rt, key = obj.get("resource_type"), obj.get("object_id")
        if not isinstance(rt, str) or not isinstance(key, str):
            raise ValueError(stale)
        value = saved["entries"].get(rt, {}).get(key)
        if not value or key in expected.setdefault(rt, {}):
            raise ValueError(stale)
        expected[rt][key] = value
    if current is not None and current != {"source": source_id, "entries": expected}:
        raise ValueError(stale)


def run_restore(tenant_id: int, snapshot_ts: str, selection: dict | None,
                mode: str, actor: str, target_tenant_id: int | None = None,
                note: str | None = None, job_id: int | None = None,
                preview_id: int | None = None) -> dict:
    """Same-tenant restore, or clone/promote when target_tenant_id points at a
    different tenant of the SAME provider: source snapshot -> target tenant."""
    assert mode in ("dry_run", "apply")
    with SessionLocal() as db:
        src = db.get(Tenant, tenant_id)
        if src is None:
            raise ValueError("tenant not found")
        t = db.get(Tenant, target_tenant_id) if target_tenant_id else src
        if t is None:
            raise ValueError("target tenant not found")
        if t.provider != src.provider:
            raise ValueError(f"provider mismatch: {src.provider} snapshot cannot be "
                             f"applied to a {t.provider} tenant")
        src_key = crypto.unwrap_data_key(src.wrapped_data_key)
        data_key = crypto.unwrap_data_key(t.wrapped_data_key)
        creds = crypto.decrypt(t.enc_credentials, data_key).decode()
        adapter = get_adapter(t.provider, t.base_url, creds)

        from app.providers.base import split_unavailable
        snap, source_missing = split_unavailable(storage.read_for_diff(src.slug, snapshot_ts, src_key))
        live, _unavail = split_unavailable(adapter.export())
        if not isinstance(live, dict) or any(not isinstance(v, (dict, list)) for v in live.values()):
            raise ValueError("Target returned incomplete collections. Refresh and preview again.")
        _validate_target(adapter, t.provider, live, snap)
        adapter.begin_restore(snap, live)   # adapters build id-remap state here
        # Clones match by natural key only - see build_plan's id_match note.
        plan = build_plan(snap, live, selection, adapter, id_match=(t.id == src.id))

        # Real 0-100% progress: the plan tells us exactly how many objects will
        # be written, so the job reports done/total per object instead of a
        # raw API-call count.
        excluded = sorted(set(source_missing) | set(_unavail) | (set(snap) - set(live)))
        for item in plan:
            if item["resource_type"] in excluded:
                item.update(restorable=False, action="unverified", field_changes=[],
                            changed_fields=[], reason="Source or target could not be read")
        review = _review(plan, src.id, t, adapter)
        if mode == "apply":
            prior = db.get(RestoreRun, preview_id) if preview_id else None
            require_preview(prior, actor, src.id, t.id, snapshot_ts, selection, review)
        _prog = None
        if job_id is not None and mode == "apply":
            from app.core.jobs import set_progress as _prog
            total_writes = sum(1 for it in plan
                               if it.get("restorable", True) and it["action"] != "identical"
                               and not it["managed"])
            _prog(job_id, 0, total_writes or None)
        done_writes = 0
        for item in plan:
            obj = item.pop("_obj")
            live_obj = item.pop("_live")
            if not item.get("restorable", True):
                # A known reason = calm skip with the explanation; no reason =
                # the type itself is not auto-restorable (informational).
                item["status"] = "skipped" if item.get("reason") else "unsupported"
                item["error"] = item.pop("reason", None) or f"{item['resource_type']}: not auto-restorable yet"
                continue
            if item["action"] == "identical":
                item["status"] = "skipped"
                continue
            if item["managed"]:
                item["status"] = "skipped_managed"
                item["restorable"] = False
                continue
            if mode == "dry_run":
                # Only advertise changes covered by the server-side review.
                if item["object_id"] not in review["entries"].get(item["resource_type"], {}):
                    raise ValueError("Change missing from restore review. Run preview again.")
                item["status"] = "planned"
                continue
            try:
                pushed, live_pk = adapter.push_object(item["resource_type"], obj, live_obj)
                item["status"] = pushed
                item["live_pk"] = live_pk
            except NotImplementedError as e:
                item["status"] = "unsupported"
                item["error"] = str(e)
            except Exception as e:
                item["status"] = "failed"
                item["error"] = str(e)[:300]
            done_writes += 1
            if _prog is not None:
                try:
                    _prog(job_id, done_writes)
                except Exception:
                    pass   # progress is cosmetic, never fail the restore

        summary: dict = {"mode": mode, "total": len(plan), "comparison_excluded": excluded}
        if mode == "dry_run":
            summary["eligible"] = sum(len(rows) for rows in review["entries"].values())
        if t.id != src.id:
            summary["promote"] = {"source": src.slug, "target": t.slug}
        for it in plan:
            for key, plural in (("action", "actions"), ("status", "statuses")):
                summary.setdefault(plural, {})
                summary[plural][it[key]] = summary[plural].get(it[key], 0) + 1

        run = RestoreRun(tenant_id=t.id, snapshot_ts=snapshot_ts, mode=mode, actor=actor,
                         note=(note or "").strip()[:500] or None,
                         summary=summary, results={"items": plan, **({"review": review} if mode == "dry_run" else {})})
        db.add(run)
        db.add(AuditLog(actor=actor, action=f"restore.{mode}",
                        detail={"tenant": t.slug, "source": src.slug,
                                "snapshot": snapshot_ts, "total": len(plan)}))
        db.commit()
        if mode == "apply":
            if t.id != src.id:
                # Clones get their own alert category + template: app list,
                # compact per-type counts, link to the target's restore history.
                from app.core.alerts import alert_clone
                apps, type_counts = [], {}
                for it in plan:
                    s_, rt = it.get("status"), it["resource_type"]
                    if rt == "applications":
                        mark = {"created": "[+]", "updated": "[~]",
                                "failed": "[x]"}.get(s_)
                        if mark:
                            apps.append(f"{mark} {it.get('object_name') or it.get('object_id')}")
                        continue   # apps are listed by name, not counted
                    b = type_counts.setdefault(rt, {"ok": 0, "bad": 0, "ign": 0})
                    if s_ in ("created", "updated", "created_new_credentials"):
                        b["ok"] += 1
                    elif s_ == "failed":
                        b["bad"] += 1
                    else:
                        b["ign"] += 1
                alert_clone(src.name, t.name, "config", snapshot_ts, summary,
                            apps=apps, type_counts=type_counts, note=run.note,
                            target_tenant_id=t.id)
            else:
                from app.core.alerts import alert_restore
                alert_restore(t.name, "config", summary, note=run.note)
        return {"restore_run_id": run.id, "summary": summary, "items": plan}

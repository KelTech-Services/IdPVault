"""Diff two snapshot exports: {resource_type: [objects]} -> added/removed/changed.

Objects are normalized before comparison: volatile runtime fields (usage counters)
and denormalized *_obj expansions are stripped, so drift means CONFIG drift.
"""
import json

# Runtime telemetry / server-managed noise — never config.
VOLATILE_FIELDS = {"cache_count", "verbose_name", "verbose_name_plural",
                   "id", "pk", "client_id", "created_at", "updated_at",
                   "created", "lastUpdated", "lastMembershipUpdated",
                   "_links", "_embedded",
                   # Authentik denormalized read-only back-references — computed
                   # from OTHER objects (the app assigned to a provider), never
                   # part of the provider's own config.
                   "assigned_application_name", "assigned_application_slug",
                   "assigned_backchannel_application_name",
                   "assigned_backchannel_application_slug"}


def normalize(obj: dict) -> dict:
    out = {}
    for k, v in obj.items():
        if k in VOLATILE_FIELDS or k.endswith("_obj"):
            continue
        if isinstance(v, list) and v and all(isinstance(x, (int, str, float)) or isinstance(x, bool) for x in v):
            # Scalar reference lists (m2m ids, redirect URIs, scopes) have SET
            # semantics in provider APIs and can come back in nondeterministic
            # order (verified: Authentik's embedded-outpost `providers` list
            # reshuffles daily). Sort so pure reordering never reads as drift.
            v = sorted(v, key=lambda x: (type(x).__name__, str(x)))
        out[k] = v
    return out


def _index(objs: list[dict]) -> dict:
    out = {}
    if isinstance(objs, dict):
        objs = [objs]
    for o in objs:
        key = str(o.get("id") or o.get("pk") or o.get("client_id") or o.get("slug") or json.dumps(o, sort_keys=True))
        out[key] = o
    return out


def comparison_exclusions(old: dict, new: dict) -> set:
    """A partial read only proves membership for collections actually returned."""
    excluded = set()
    for side, other in ((old, new), (new, old)):
        refused = side.get("_unavailable") or {}
        if refused:
            excluded.update(refused)
            excluded.update(k for k in other if k not in side and not k.startswith("_"))
    return excluded


def diff_exports(old: dict, new: dict) -> dict:
    result: dict = {}
    excluded = comparison_exclusions(old, new)
    for rtype in sorted(set(old) | set(new)):
        if rtype.startswith("_") or rtype in excluded:
            continue
        a, b = _index(old.get(rtype, [])), _index(new.get(rtype, []))
        added = [b[k] for k in b.keys() - a.keys()]
        removed = [a[k] for k in a.keys() - b.keys()]
        changed = [
            {"id": k, "before": a[k], "after": b[k]}
            for k in a.keys() & b.keys()
            if json.dumps(normalize(a[k]), sort_keys=True) != json.dumps(normalize(b[k]), sort_keys=True)
        ]
        if added or removed or changed:
            result[rtype] = {"added": added, "removed": removed, "changed": changed}
    return result

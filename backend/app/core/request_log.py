"""Request telemetry. The socket peer is authoritative unless explicitly trusted."""
import hashlib
import hmac
import json
from pathlib import Path
import logging
import re
from contextvars import ContextVar
from datetime import datetime, timezone
from ipaddress import ip_address, ip_network
from time import monotonic
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import event
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders

from app.core.deploy import _general
from app.models.db import AuditLog

_current = ContextVar("request_audit", default=None)
log = logging.getLogger("uvicorn.error")


def normalize_proxies(value):
    entries = [v for v in re.split(r"[,\s]+", value.strip()) if v]
    if len(value) > 2048 or len(entries) > 32:
        raise HTTPException(422, "Enter up to 32 proxy IPs or CIDR networks.")
    result = []
    for entry in entries:
        try:
            net = ip_network(entry)
            if not net.prefixlen or "%" in entry or net.network_address.is_unspecified:
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Use exact proxy IPs or aligned CIDR networks, not hostnames, ports or wildcards.") from None
        canonical = str(net.network_address) if net.num_addresses == 1 else str(net)
        if canonical not in result:
            result.append(canonical)
    return ", ".join(result)


def _address(raw):
    if not raw or "%" in raw:
        raise ValueError
    addr = ip_address(raw)
    return getattr(addr, "ipv4_mapped", None) or addr


def source(peer, chain, proxies):
    """Walk from the app out, stopping at the first untrusted hop."""
    if not chain:
        return peer, "direct"
    try:
        nets = [ip_network(n) for n in re.split(r"[,\s]+", proxies) if n]
        trusted = lambda addr: any(n.prefixlen and addr in n for n in nets)
        if not trusted(_address(peer)):
            return peer, "ignored"
        if len(chain) != 1 or len(chain[0]) > 2048 or chain[0].count(",") >= 32:
            return peer, "invalid"
        for raw in reversed(chain[0].split(",")):
            addr = _address(raw.strip())
            if addr.is_unspecified or addr.is_multicast:
                raise ValueError
            if not trusted(addr):
                return str(addr), "proxy"
    except (TypeError, ValueError):
        pass
    return peer, "invalid"


@event.listens_for(AuditLog, "before_insert")
def attach_request(mapper, connection, target):
    context = _current.get()
    if context and (target.detail is None or isinstance(target.detail, dict)):
        target.detail = {**(target.detail or {}), "request": dict(context)}


# A NAT gateway alone cannot identify a proxy. The optional mounted policy
# pins a single transport peer, virtual host and a per-application key digest.
_POLICY = Path("/secrets/proxy-auth.json")
_AUTH = b"x-app-proxy-auth"
_ADDR = b"x-app-proxy-ip"


def proxy_policy():
    try:
        raw = _POLICY.read_bytes()
    except FileNotFoundError:
        return None
    except OSError:
        return {}
    try:
        policy = json.loads(raw)
        if not isinstance(policy, dict) or not re.fullmatch(r"[a-f0-9]{64}", policy.get("sha256", "")):
            return {}
        return policy
    except (ValueError, TypeError):
        return {}


def verified_source(peer, headers, policy):
    supplied = headers.getlist("x-app-proxy-auth")
    claimed = headers.getlist("x-app-proxy-ip")
    if not supplied and not claimed:
        return peer, "ignored" if ("x-forwarded-for" in headers or "x-real-ip" in headers) else "direct"
    if not policy or len(supplied) != 1 or len(claimed) != 1:
        return peer, "ignored"
    if peer != policy.get("peer") or headers.getlist("host") != [policy.get("host")]:
        return peer, "ignored"
    key = supplied[0]
    if not re.fullmatch(r"[0-9a-f]{64}", key) or not hmac.compare_digest(
            hashlib.sha256(key.encode("ascii")).hexdigest(), policy["sha256"]):
        return peer, "ignored"
    try:
        client = _address(claimed[0])
        if client.is_multicast or client.is_unspecified:
            raise ValueError
    except ValueError:
        return peer, "invalid"
    return str(client), "authenticated_proxy"


class RequestLog:
    def __init__(self, app):
        self.app = app
        self.policy = proxy_policy()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        start = monotonic()
        rid = uuid4().hex
        peer = (scope.get("client") or ("unknown", 0))[0]
        headers = Headers(scope=scope)
        # Remove proxy credentials before routing, exception handling or tracing.
        scope["headers"] = [(k,v) for k,v in scope["headers"]
                            if k.lower() not in (_AUTH, _ADDR)]
        chain = headers.getlist("x-forwarded-for") or headers.getlist("x-real-ip")
        try:
            if self.policy is not None:
                client, via = verified_source(peer, headers, self.policy)
            elif "x-app-proxy-auth" in headers or "x-app-proxy-ip" in headers:
                client, via = peer, "ignored"
            else:
                proxies = (await run_in_threadpool(_general)).get("trusted_proxies", "") if chain else ""
                client, via = source(peer, chain, proxies)
        except Exception:
            # Diagnostics must not break readiness or trust a header on DB failure.
            client, via = peer, "unavailable"
        # Only a verified hop can supply the external scheme for generated links.
        # Proxies must overwrite X-Forwarded-Proto; never downgrade native TLS.
        if via in ("proxy", "authenticated_proxy") and headers.getlist("x-forwarded-proto") == ["https"]:
            scope["scheme"] = "https"
        info = dict(request_id=rid, client_ip=client, peer_ip=peer, source=via)
        scope.setdefault("state", {})["request_log"] = info
        token = _current.set(info)
        status = 500

        async def logged_send(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)["X-Request-ID"] = rid
            await send(message)

        try:
            await self.app(scope, receive, logged_send)
        finally:
            _current.reset(token)
            # Only framework route patterns, never raw paths, query, referrer or body.
            route = getattr(scope.get("route"), "path", None) or "unmatched"
            method = scope.get("method", "")
            log.info("%s", json.dumps(dict(
                event="http_request", at=datetime.now(timezone.utc).isoformat(),
                method=method if method in {"GET","HEAD","OPTIONS","POST","PUT","PATCH","DELETE"} else "OTHER",
                route=route, status=status, duration_ms=round(1000 * (monotonic()-start), 2),
                **info), separators=(",", ":")))

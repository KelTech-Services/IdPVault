import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from app.core import request_log as rl


@pytest.mark.parametrize("raw", ["*", "::/0", "0.0.0.0/0", "example.net", "https://proxy", "192.0.2.1:80", "192.0.2.10/24", "fe80::1%lo", "1.2.3.4," * 33])
def test_bad_proxy(raw):
    with pytest.raises(HTTPException) as err:
        rl.normalize_proxies(raw)
    assert err.value.status_code == 422


def test_normalize():
    assert rl.normalize_proxies(" 192.0.2.10, 192.0.2.10/32  2001:db8::/64 ") == "192.0.2.10, 2001:db8::/64"
    assert rl.normalize_proxies("") == ""


@pytest.mark.parametrize("peer,chain,expected,via", [
    ("192.0.2.1", [], "192.0.2.1", "direct"),
    ("192.0.2.1", ["203.0.113.9"], "192.0.2.1", "ignored"),
    ("192.0.2.10", ["203.0.113.9"], "203.0.113.9", "proxy"),
    ("192.0.2.10", ["forged, 203.0.113.9, 2001:db8::2"], "203.0.113.9", "proxy"),
    ("::ffff:192.0.2.10", ["::ffff:203.0.113.9"], "203.0.113.9", "proxy"),
    ("2001:db8::2", ["2001:db8:2::1"], "2001:db8:2::1", "proxy"),
    ("192.0.2.10", ["203.0.113.9", "203.0.113.8"], "192.0.2.10", "invalid"),
    ("192.0.2.10", ["203.0.113.9, unknown"], "192.0.2.10", "invalid"),
    ("192.0.2.10", ["192.0.2.10"], "192.0.2.10", "invalid"),
    ("192.0.2.10", ["a" * 2050], "192.0.2.10", "invalid"),
])
def test_chain(peer, chain, expected, via):
    assert rl.source(peer, chain, "192.0.2.10, 2001:db8::/64") == (expected, via)


@pytest.mark.parametrize("header,trust,via", [(None, "", "direct"), (b"x-forwarded-for", "", "ignored"),
    (b"x-forwarded-for", "192.0.2.10", "proxy"), (b"x-real-ip", "192.0.2.10", "proxy"),
    (b"x-forwarded-for", None, "unavailable")])
@pytest.mark.parametrize("status", [200, 403, 500])
def test_request(monkeypatch, header, trust, via, status):
    def settings():
        if trust is None:
            raise RuntimeError("configuration unavailable")
        return {"trusted_proxies": trust}
    monkeypatch.setattr(rl, "_general", settings)
    lines, sent = [], []
    monkeypatch.setattr(rl.log, "info", lambda fmt, value: lines.append(fmt % value))
    row = SimpleNamespace(detail={"prior": True})
    async def endpoint(scope, receive, send):
        scope["route"] = SimpleNamespace(path="/events/{id}")
        rl.attach_request(None, None, row)
        if status == 500:
            raise RuntimeError("intentional")
        await send({"type":"http.response.start","status":status,"headers":[]})
        await send({"type":"http.response.body","body":b""})
    async def send(msg):
        sent.append(msg)
    headers = [(b"referer", b"private-marker"),(b"cookie", b"private-marker"),(b"x-request-id", b"private-marker")]
    if header:
        headers.append((header, b"203.0.113.9"))
    scope = dict(type="http", method="GET", client=("192.0.2.10", 8822), path="/events/private-marker",
                 query_string=b"secret=private-marker", headers=headers)
    async def exercise():
        try:
            await rl.RequestLog(endpoint)(scope, None, send)
        finally:
            assert rl._current.get() is None
    if status == 500:
        with pytest.raises(RuntimeError, match="intentional"):
            asyncio.run(exercise())
    else:
        asyncio.run(exercise())
    assert len(lines) == 1 and "private-marker" not in lines[0]
    record = json.loads(lines[0])
    assert record["source"] == via and record["status"] == status and record["duration_ms"] >= 0
    assert record["client_ip"] == ("203.0.113.9" if via == "proxy" else "192.0.2.10")
    assert row.detail["prior"] and row.detail["request"]["request_id"] == record["request_id"]
    if status != 500:
        assert dict(sent[0]["headers"])[b"x-request-id"].decode() == record["request_id"]

"""Per-app authenticated headers for deployments with shared NAT."""
import asyncio
import hashlib
import json
from unittest.mock import Mock

import pytest
from starlette.datastructures import Headers
from app.core import request_log as rl

KEY = "1" * 64
PEER = "192.0.2.7"
CLIENT = "198.51.100.11"
HOST = "dev.example.test"
POLICY = dict(peer=PEER, host=HOST, sha256=hashlib.sha256(KEY.encode()).hexdigest())


@pytest.mark.parametrize("key,client,host,peer,via", [
    (KEY, CLIENT, HOST, PEER, "authenticated_proxy"),
    (KEY, "2001:db8::1", HOST, PEER, "authenticated_proxy"),
    ("2"*64, CLIENT, HOST, PEER, "ignored"),
    (KEY, CLIENT, HOST, CLIENT, "ignored"),
    (KEY, CLIENT, "other.example.test", PEER, "ignored"),
    (KEY, CLIENT + ", " + CLIENT, HOST, PEER, "invalid"),
    (KEY, "::", HOST, PEER, "invalid"),
    ("", CLIENT, HOST, PEER, "ignored"),
])
def test_verified(key, client, host, peer, via):
    headers = Headers({"host":host, "x-app-proxy-auth":key, "x-app-proxy-ip":client})
    assert rl.verified_source(peer,headers,POLICY) == (client if via=="authenticated_proxy" else peer, via)


@pytest.mark.parametrize("mode", ["ok", "duplicate", "wrong", "missing", "invalid-policy", "double-ip", "direct"])
def test_no_downgrade(monkeypatch, mode):
    headers = [(b"host", HOST.encode()), (b"x-forwarded-proto", b"https"),
               (b"x-forwarded-for", b"203.0.113.85")]
    proof = (b"x-app-proxy-auth", KEY.encode())
    addr = (b"x-app-proxy-ip", CLIENT.encode())
    if mode != "missing":
        headers.extend([proof,addr])
    if mode == "duplicate":
        headers.append(proof)
    if mode == "double-ip":
        headers.append(addr)
    if mode == "direct":
        headers = [(b"host",HOST.encode())]
    policy = {} if mode == "invalid-policy" else dict(POLICY)
    if mode == "wrong":
        policy["sha256"] = "f"*64
    monkeypatch.setattr(rl,"proxy_policy",lambda:policy)
    monkeypatch.setattr(rl,"_general",lambda:{"trusted_proxies":PEER})
    logger = Mock()
    monkeypatch.setattr(rl,"log",logger)
    scope = dict(type="http",scheme="http",client=(PEER,1234),method="POST",headers=headers)
    async def endpoint(scope,receive,send):
        h=Headers(scope=scope)
        assert "x-app-proxy-auth" not in h and "x-app-proxy-ip" not in h
        assert scope["scheme"]==("https" if mode=="ok" else "http")
        await send({"type":"http.response.start","status":200,"headers":[]})
    async def send(msg):
        assert dict(msg["headers"])[b"x-request-id"]
    asyncio.run(rl.RequestLog(endpoint)(scope,None,send))
    raw = logger.info.call_args.args[1]
    assert KEY not in raw and "203.0.113.85" not in raw
    info=json.loads(raw)
    assert info["client_ip"]==(CLIENT if mode=="ok" else PEER)
    assert info["source"]==("authenticated_proxy" if mode=="ok" else "direct" if mode=="direct" else "ignored")


def test_policy_file(tmp_path,monkeypatch):
    f=tmp_path/"proxy-auth.json"
    monkeypatch.setattr(rl,"_POLICY",f)
    assert rl.proxy_policy() is None
    f.write_text("invalid")
    assert rl.proxy_policy()=={}
    f.write_text(json.dumps(POLICY))
    assert rl.proxy_policy()==POLICY

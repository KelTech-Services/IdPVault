import base64
import json
import time

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from app.core import activation as act, license as lic
from app.api import routes_license as routes


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


@pytest.mark.parametrize("refresh", [False, True])
@pytest.mark.parametrize("case", [
    "good", "broken", "expired", "wrong_product", "wrong_install", "legacy",
    "wrong_prefix", "bad_signature", "malformed", "no_token", "no_ok", "inconsistent",
    "bad_shape", "non_json", "redirect", "bad_cap",
])
def test_online_entitlement_preservation(monkeypatch, refresh, case):
    key = "IDPV-ABCD-EFGH-JKMN-PQRS"
    signer = Ed25519PrivateKey.generate()
    pub = signer.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    monkeypatch.setattr(lic, "PUBLIC_KEY_B64", base64.b64encode(pub).decode())
    monkeypatch.setattr(act, "instance_id", lambda: "local")
    now = int(time.time())
    payload = dict(tier="business", product="idpvault", kind="entitlement",
                   customer="QA", max_tenants=3, max_users=None, features=[],
                   instance_id="local", expires=now+86400, issued=now,
                   license_key=key[:9]+"...")

    def signed(data):
        raw = json.dumps(data).encode()
        return b64(raw)+"."+b64(signer.sign(raw))

    prior = dict(kind="activation", key=key, refreshed=now-3600,
                 token=signed(dict(payload, issued=now-3600)))
    assert lic.verify(prior["token"])["_status"] == "active"
    writes, audits = [], []
    monkeypatch.setattr(act, "stored", lambda: prior.copy())
    monkeypatch.setattr(act, "_store", writes.append)
    monkeypatch.setattr(routes, "_audit", lambda *args: audits.append(args))
    monkeypatch.setattr(routes, "get_license", lambda: {"valid": bool(lic.verify(writes[-1]["token"]))})
    monkeypatch.setattr(act, "_user_agent", lambda: "test")
    payload.update({"expired": {"expires": now-120}, "wrong_product": {"product": "other"},
                    "wrong_install": {"instance_id": "other"}, "legacy": {"kind": "legacy"},
                    "wrong_prefix": {"license_key": "other"}, "bad_cap": {"max_tenants": -1},
                    "bad_shape": {"features": "not-a-list"}}.get(case, {}))
    token = signed(payload)
    if case == "bad_signature":
        token = token.split(".")[0]+"."+b64(bytes(64))
    if case == "broken":
        token = "invalid"
    response = dict(ok=True, entitlement=token, tier=payload["tier"],
                    paid_through=payload["expires"], max_tenants=payload["max_tenants"])
    if case == "no_token":
        response.pop("entitlement")
    if case == "no_ok":
        response.pop("ok")
    if case == "inconsistent":
        response["tier"] = "unexpected"

    class Reply:
        status_code = 302 if case == "redirect" else 200

        def json(self):
            if case == "non_json":
                raise ValueError("not JSON")
            return [] if case == "malformed" else response

    monkeypatch.setattr(act.httpx, "post", lambda *a, **kw: Reply())
    if refresh:
        act.refresh()
    elif case == "good":
        assert routes.install_license(routes.LicenseIn(token=key), None)["valid"]
    else:
        with pytest.raises(routes.HTTPException) as err:
            routes.install_license(routes.LicenseIn(token=key), None)
        assert err.value.status_code == 502
    if case == "good":
        assert len(writes) == 1 and writes[0]["token"] == token
        assert len(audits) == int(not refresh)
    else:
        assert not writes and not audits

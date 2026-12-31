"""Export fidelity and actionable warnings for migration review."""
from app.core import tfexport as tf


def test_branding_singleton_and_absence():
    for raw, count in (({}, 1), ([{}], 1), (None, 0), ([], 0)):
        _, report = tf.export_bundle("auth0", {"branding": raw}, ["branding"], "Example")
        assert report["total"] == count
    _, report = tf.export_bundle("auth0", {}, ["branding"], "Example")
    assert report["total"] == 0


def test_okta_oauth_warning_only_for_emitted_claim():
    oauth = {"application_type": "web", "grant_types": ["authorization_code"]}
    app = {"id": "0oaTest", "name": "oidc_client", "label": "Example",
           "signOnMode": "OPENID_CONNECT", "settings": {"oauthClient": oauth}}
    assert "requires SSWS" not in tf.export_object("okta", "apps", app)["hcl"]
    oauth["groupsClaim"] = {"type": "FILTER", "filterType": "STARTS_WITH",
                            "value": "sample", "name": "groups"}
    hcl = tf.export_object("okta", "apps", app)["hcl"]
    assert "groups_claim {" in hcl and "requires SSWS" in hcl
    assert "skips it with OAuth 2.0" in hcl
    files, _ = tf.export_bundle("okta", {"apps": [app]}, ["apps"], "Example")
    assert "requires SSWS" in files["apps.tf"]

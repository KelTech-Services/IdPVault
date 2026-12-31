"""Nested provider credentials must not become HCL literals."""
import json
import pytest
from app.core import tfexport as tf


@pytest.mark.parametrize("field,source", [
    ("settings", {"auth": [{"clientSecret": "fixture-private"}]}),
    ("config", json.dumps({"access_token": "fixture-private"})),
    ("bindings", [{"inner": {"password": "fixture-private"}}]),
    ("options", {"headers": {"apiKey": "fixture-private"}}),
])
def test_compound_input(field, source):
    assert tf._sensitive_input(field, source, {})
    assert not tf._sensitive_input("options", {"display": "public"}, {})


def test_nested_inputs_in_preview_and_bundle(monkeypatch):
    attrs = {"value": {"req": True, "opt": False, "sensitive": True, "type": "string"}}
    schema = {"attrs": {}, "blocks": {"secrets": {"schema": {"attrs": attrs}}}}
    monkeypatch.setattr(tf, "load_schema", lambda p: {"resources": {"auth0_action": schema}})
    monkeypatch.setattr(tf, "_flatten", lambda p, r, obj, attrs: obj)
    obj = {"secrets": [{"value": "fixture-private-1"}, {"value": "fixture-private-2"}]}
    hcl, _, variables = tf.emit_resource("auth0", "auth0_action", obj, "actions", "sample")
    declarations = tf._variables_tf("auth0", variables)
    assert "fixture-private" not in hcl + declarations + str(variables)
    assert len(set(v[0] for v in variables)) == 2
    for name, _, t in variables:
        assert "var." + name in hcl and t == "string"
        assert 'variable "' + name + '"' in declarations


def test_single_declarations(monkeypatch):
    monkeypatch.setattr(tf, "tf_resource_for", lambda *a: ("auth0_action", None))
    monkeypatch.setattr(tf, "display_name", lambda *a: "test")
    monkeypatch.setattr(tf, "import_id", lambda *a: "abc")
    monkeypatch.setattr(tf, "emit_resource", lambda *a, **kw:
                        ("attr = var.sample", [], [("sample", "sample", "string")]))
    result = tf.export_object("auth0", "actions", {})
    assert result["hcl"].count('variable "sample"') == 1
    assert "sensitive   = true" in result["hcl"]
    assert 'variable "auth0_domain"' not in result["hcl"]

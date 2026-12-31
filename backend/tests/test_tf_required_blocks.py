"""Missing nested data must be explicit, not invalid empty config or made-up secrets."""
from app.core import tfexport as tf


def test_missing_action_inputs():
    sample = {"name": "Example", "secrets": [{"value": "never-literal"}, {"value": "also-private"}]}
    hcl, _, inputs = tf.emit_resource("auth0", "auth0_action", sample, "actions", "sample")
    names = {name for name, _, _ in inputs}
    for field in ("supported_triggers_0_id", "supported_triggers_0_version",
                  "secrets_0_name", "secrets_1_name", "secrets_0_value", "secrets_1_value"):
        key = "sample_block_" + field
        assert key in names and "var." + key in hcl
    assert "never-literal" not in hcl and "also-private" not in hcl
    assert hcl.count("supported_triggers {") == 1


def test_supplied_trigger_not_duplicated():
    trigger = {"id": "post-login", "version": "v3"}
    hcl, _, inputs = tf.emit_resource("auth0", "auth0_action", {"supported_triggers": [trigger]},
                                     "actions", "sample")
    assert hcl.count("supported_triggers {") == 1
    assert "post-login" in hcl and "v3" in hcl
    assert not any("supported_triggers" in key for key, _, _ in inputs)


def test_provider_constraints_match_metadata():
    for provider in ("auth0", "authentik", "okta"):
        version = tf.load_schema(provider)["provider_version"]
        assert f'version = "= {version}"' in tf._provider_tf(provider)
    trigger = tf.load_schema("auth0")["resources"]["auth0_action"]["blocks"]["supported_triggers"]
    assert trigger["min_items"] == trigger["max_items"] == 1

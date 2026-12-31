"""Check the actual HTTPX client API with no network traffic."""
import httpx
import pytest
from app.core import saml


@pytest.mark.parametrize("redirects", [0, 3, 4])
def test_metadata_redirect_limit(monkeypatch, redirects):
    seen = []

    def serve(transport, request):
        seen.append(request.url.path)
        if len(seen) <= redirects:
            return httpx.Response(302, headers={"Location": f"/step/{len(seen)}"})
        return httpx.Response(200, content=b"""<EntityDescriptor
            xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="test">
            <IDPSSODescriptor>
              <SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
                  Location="https://idp.invalid/login"/>
              <KeyDescriptor use="signing">
                <X509Certificate xmlns="http://www.w3.org/2000/09/xmldsig#">QUJD</X509Certificate>
              </KeyDescriptor>
            </IDPSSODescriptor></EntityDescriptor>""")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", serve)
    url = "https://idp.invalid/metadata"
    if redirects > 3:
        with pytest.raises(httpx.TooManyRedirects):
            saml.fetch_metadata(url)
        assert len(seen) == 4
    else:
        result = saml.fetch_metadata(url)
        assert result["entity_id"] == "test"
        assert result["sso_url"] == "https://idp.invalid/login"
        assert len(seen) == redirects + 1

import pytest

from signalcrawler.urls import normalize_url


def test_normalize_url_removes_tracking_and_sorts_query() -> None:
    assert normalize_url("HTTPS://Example.COM:443/path/?utm_source=x&b=2&a=1#hero") == "https://example.com/path?a=1&b=2"


def test_normalize_url_adds_https_and_preserves_non_default_port() -> None:
    assert normalize_url("Example.com:8443/") == "https://example.com:8443/"


@pytest.mark.parametrize("target", ["localhost", "service.local", "127.0.0.1", "10.0.0.8", "169.254.1.1", "file:///etc/passwd"])
def test_normalize_url_rejects_private_or_non_http_targets(target: str) -> None:
    with pytest.raises(ValueError):
        normalize_url(target)

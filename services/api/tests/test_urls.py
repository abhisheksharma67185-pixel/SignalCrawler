from signalcrawler.urls import normalize_url


def test_normalize_url_removes_tracking_and_sorts_query() -> None:
    assert normalize_url("HTTPS://Example.COM:443/path/?utm_source=x&b=2&a=1#hero") == "https://example.com/path?a=1&b=2"


def test_normalize_url_adds_https_and_preserves_non_default_port() -> None:
    assert normalize_url("Example.com:8443/") == "https://example.com:8443/"


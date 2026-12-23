"""Live scrape check across the 8 configured official news sources."""
import os
import pytest

from pipeline.src.scrapers.fetcher import NewsFetcher, load_sources_config


@pytest.mark.skipif(
    os.environ.get("SKIP_LIVE_TESTS") == "1",
    reason="Live scrape check disabled via SKIP_LIVE_TESTS=1",
)
def test_live_scrape_sources_isolated():
    """Verify per-source error isolation and that valid source configs exist for all 8 newspapers."""
    sources = load_sources_config()
    ids = {s["id"] for s in sources}
    assert ids == {"thepaper", "infzm", "zaobao", "udn", "asahi", "mainichi", "jiji", "sankei"}

    fetcher = NewsFetcher(timeout=10, request_delay=0.2)
    articles, statuses = fetcher.fetch_all(sources, limit_per_source=1)
    assert len(statuses) == 8
    for st in statuses:
        assert st.status in {"ok", "partial", "blocked", "error", "no_articles"}
    # Every returned article must be clean, non-empty, and pass minimum structure checks
    for art in articles:
        assert art.title
        assert len(art.paragraphs) >= 2
        assert art.url.startswith("http")

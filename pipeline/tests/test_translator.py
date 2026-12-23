"""Mocked unit tests for TranslatorService (gtx primary, fallbacks, per-backend rate-limiting, batching)."""
from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

from pipeline.src.translator import GTX_ENDPOINT, MYMEMORY_ENDPOINT, TranslatorService


class _FakeResponse:
    def __init__(self, status_code: int, payload: object) -> None:
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


def test_gtx_primary_parses_nested_segments_and_caches(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    tr = TranslatorService(cache_path=cache_db, enabled=True, request_delay=0.0, max_retries=0)
    calls = []

    def fake_get(url, params=None, timeout=12):
        calls.append((url, params))
        assert url == GTX_ENDPOINT
        assert params["client"] == "gtx"
        assert params["sl"] == "ja"
        assert params["tl"] == "vi"
        assert params["dt"] == "t"
        return _FakeResponse(
            200,
            [[["Chính phủ Nhật Bản ", "日本政府は", None, None], ["công bố kế hoạch.", "計画を発表した。", None, None]]],
        )

    tr._session.get = fake_get  # type: ignore[method-assign]
    out1 = tr.translate("日本政府は計画を発表した。", src_lang="ja")
    out2 = tr.translate("日本政府は計画を発表した。", src_lang="ja")
    assert out1 == "Chính phủ Nhật Bản công bố kế hoạch."
    assert out2 == out1
    assert len(calls) == 1  # second call served from SQLite cache
    tr.close()


def test_per_backend_rate_limit_falls_back_to_deep_translator_then_mymemory(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    tr = TranslatorService(cache_path=cache_db, enabled=True, request_delay=0.0, max_retries=0)

    def fake_get(url, params=None, timeout=12):
        if url == GTX_ENDPOINT:
            return _FakeResponse(429, {})
        if url == MYMEMORY_ENDPOINT:
            return _FakeResponse(
                200,
                {
                    "responseStatus": 200,
                    "quotaFinished": False,
                    "responseData": {"translatedText": "Kinh tế ổn định"},
                },
            )
        raise AssertionError(f"Unexpected URL: {url}")

    tr._session.get = fake_get  # type: ignore[method-assign]

    deep_mock = MagicMock()
    deep_mock.translate.side_effect = ["Kế hoạch mới", RuntimeError("Too many requests (429)")]
    tr._translators["zh-CN"] = deep_mock

    # First call: gtx trips 429 -> falls back to deep_translator and succeeds
    r1 = tr.translate("新计划", src_lang="zh-Hans")
    assert r1 == "Kế hoạch mới"
    assert "gtx" in tr._rate_limited_backends
    assert "deep_translator" not in tr._rate_limited_backends
    assert "mymemory" not in tr._rate_limited_backends

    # Second call: gtx skipped, deep_translator trips 429 -> falls back to mymemory and succeeds
    r2 = tr.translate("稳定经济", src_lang="zh-Hans")
    assert r2 == "Kinh tế ổn định"
    assert "deep_translator" in tr._rate_limited_backends
    assert "mymemory" not in tr._rate_limited_backends
    tr.close()


def test_mymemory_quota_finished_marks_only_mymemory(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    tr = TranslatorService(
        cache_path=cache_db,
        enabled=True,
        request_delay=0.0,
        max_retries=0,
        backends=("mymemory",),
    )

    def fake_get(url, params=None, timeout=12):
        return _FakeResponse(
            200,
            {"responseStatus": 429, "quotaFinished": True, "responseData": {"translatedText": "MYMEMORY WARNING"}},
        )

    tr._session.get = fake_get  # type: ignore[method-assign]
    assert tr.translate("economy", src_lang="en") == ""
    assert "mymemory" in tr._rate_limited_backends
    assert tr._all_backends_limited is True
    tr.close()


def test_batch_newline_grouping_and_mismatch_fallback(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    tr = TranslatorService(
        cache_path=cache_db,
        enabled=True,
        request_delay=0.0,
        max_retries=0,
        backends=("gtx",),
    )
    seen_queries = []

    def fake_get(url, params=None, timeout=12):
        q = params["q"]
        seen_queries.append(q)
        if "\n" in q:
            # Simulate Google collapsing two lines into one (mismatch) on the batch
            return _FakeResponse(200, [[["merged line", q, None, None]]])
        return _FakeResponse(200, [[[f"VI:{q}", q, None, None]]])

    tr._session.get = fake_get  # type: ignore[method-assign]
    res = tr.translate_batch(["经济", "企业"], src_lang="zh-Hans")
    assert res == {"经济": "VI:经济", "企业": "VI:企业"}
    # 1 batched call + 2 individual fallback calls
    assert len(seen_queries) == 3
    assert seen_queries[0] == "经济\n企业"
    tr.close()


def test_backfill_vocab_prioritizes_leveled_entries_and_respects_limit(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    tr = TranslatorService(
        cache_path=cache_db,
        enabled=True,
        request_delay=0.0,
        max_retries=0,
        backends=("gtx",),
    )

    def fake_get(url, params=None, timeout=12):
        q = params["q"]
        lines = [f"vi_{line}" for line in q.splitlines()]
        return _FakeResponse(200, [[["\n".join(lines), q, None, None]]])

    tr._session.get = fake_get  # type: ignore[method-assign]

    vocab = {
        "zh:甲": {"lemma": "甲", "language": "zh", "level": None, "meanings_en": ["alpha"], "meanings_vi": []},
        "zh:乙": {"lemma": "乙", "language": "zh", "level": "HSK3", "meanings_en": ["beta"], "meanings_vi": []},
        "zh:丙": {"lemma": "丙", "language": "zh", "level": "HSK2", "meanings_en": ["gamma"], "meanings_vi": []},
        "zh:丁": {"lemma": "丁", "language": "zh", "level": "HSK1", "meanings_en": ["delta"], "meanings_vi": ["đã có"]},
    }

    filled = tr.backfill_vocab_vi(vocab, max_new_lookups=2)
    assert filled == 2
    assert vocab["zh:乙"]["meanings_vi"] == ["vi_beta"]
    assert vocab["zh:丙"]["meanings_vi"] == ["vi_gamma"]
    # Unleveled entry skipped because budget of 2 went to leveled entries
    assert vocab["zh:甲"]["meanings_vi"] == []
    # Existing meanings_vi preserved
    assert vocab["zh:丁"]["meanings_vi"] == ["đã có"]
    tr.close()


def test_backfill_skips_pure_numbers_and_latin_tokens(tmp_path):
    tr = TranslatorService(cache_path=tmp_path / "cache.sqlite", enabled=True, request_delay=0)
    called_texts = []

    def fake_batch(texts, src_lang="auto"):
        called_texts.extend(texts)
        return {t: f"vi:{t}" for t in texts}

    tr.translate_batch = fake_batch  # type: ignore[method-assign]
    vocab = {
        "zh:2026": {"lemma": "2026", "language": "zh", "level": None, "meanings_vi": [], "meanings_en": []},
        "zh:Luqman": {"lemma": "Luqman", "language": "zh", "level": None, "meanings_vi": [], "meanings_en": []},
        "zh:相册": {"lemma": "相册", "language": "zh", "level": None, "meanings_vi": [], "meanings_en": []},
    }
    filled = tr.backfill_vocab_vi(vocab, max_new_lookups=100)
    assert filled == 1
    assert called_texts == ["相册"]
    assert vocab["zh:2026"]["meanings_vi"] == []
    assert vocab["zh:Luqman"]["meanings_vi"] == []
    assert vocab["zh:相册"]["meanings_vi"] == ["vi:相册"]
    tr.close()

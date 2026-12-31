"""Unit tests for incremental vocab enrichment, quota caps, priority ordering, and backlog hygiene."""
from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import Any, Dict, List

from pipeline.src.models import SCHEMA_VERSION, validate_content_pack, validate_manifest
from pipeline.src.packager import VOCAB_ENRICHMENT_PACK_ID, write_pack_and_manifest
from pipeline.src.translator import TranslatorService, _vocab_backfill_priority
from pipeline.src.vocab_enricher import (
    VOCAB_ENRICHMENT_FILENAME,
    VOCAB_STUB_FIELDS,
    enrich_vocab_daily,
    export_book_vocab_backlog,
)


def _write_gz_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(gzip.compress(raw, compresslevel=6))


def _read_gz_json(path: Path) -> Dict[str, Any]:
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def _stub(
    lemma: str,
    lang: str = "zh",
    *,
    reading: str = "",
    traditional: str | None = None,
    han_viet: str | None = None,
    level: str | None = None,
    pos: str = "noun",
    meanings_vi: List[str] | None = None,
    meanings_en: List[str] | None = None,
) -> Dict[str, Any]:
    return {
        "lemma": lemma,
        "language": lang,
        "reading": reading,
        "simplified": lemma if lang == "zh" else None,
        "traditional": (traditional or lemma) if lang == "zh" else None,
        "han_viet": han_viet,
        "level": level,
        "pos": pos,
        "meanings_vi": list(meanings_vi or []),
        "meanings_en": list(meanings_en or []),
    }


class _FakeDictLookup:
    """Minimal offline dictionary stub that resolves only entries in `entries`."""

    def __init__(self, entries: Dict[str, Dict[str, Any]] | None = None) -> None:
        self._entries = entries or {}

    def lookup_ja(
        self,
        lemma: str,
        default_reading: str = "",
        default_pos: str = "other",
    ) -> Dict[str, Any]:
        return dict(
            self._entries.get(
                f"ja:{lemma}",
                _stub(lemma, "ja", reading=default_reading, pos=default_pos),
            )
        )

    def lookup_zh(
        self,
        simplified: str,
        traditional: str = "",
        reading: str = "",
        default_pos: str = "other",
    ) -> Dict[str, Any]:
        return dict(
            self._entries.get(
                f"zh:{simplified}",
                _stub(
                    simplified,
                    "zh",
                    reading=reading,
                    traditional=traditional or simplified,
                    pos=default_pos,
                ),
            )
        )


def test_backfill_vi_four_tier_priority_and_frequency_tiebreak(tmp_path: Path):
    tr = TranslatorService(
        cache_path=tmp_path / "cache.sqlite",
        enabled=True,
        target_lang="vi",
        request_delay=0.0,
    )
    called_order: List[str] = []

    def fake_batch(texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        called_order.extend(texts)
        return {t: f"vi:{t}" for t in texts}

    tr.translate_batch = fake_batch  # type: ignore[method-assign]

    vocab = {
        # Tier 3: unleveled, missing only VI (has EN)
        "zh:丁": _stub("丁", "zh", level=None, meanings_en=["tier3_d"]),
        # Tier 2: leveled, missing only VI (has EN)
        "zh:丙": _stub("丙", "zh", level="HSK3", meanings_en=["tier2_c"]),
        # Tier 1: unleveled, missing both (low freq)
        "zh:乙": _stub("乙", "zh", level=None),
        # Tier 1: unleveled, missing both (high freq -> beats 乙)
        "zh:戊": _stub("戊", "zh", level=None),
        # Tier 0: leveled, missing both (low freq)
        "zh:甲": _stub("甲", "zh", level="HSK2"),
        # Tier 0: leveled, missing both (high freq -> beats 甲)
        "zh:己": _stub("己", "zh", level="HSK1"),
    }
    freq = {"zh:己": 10, "zh:甲": 2, "zh:戊": 8, "zh:乙": 1, "zh:丙": 5, "zh:丁": 99}

    assert _vocab_backfill_priority(vocab["zh:己"]) == 0
    assert _vocab_backfill_priority(vocab["zh:戊"]) == 1
    assert _vocab_backfill_priority(vocab["zh:丙"]) == 2
    assert _vocab_backfill_priority(vocab["zh:丁"]) == 3

    # Quota 4: should pick Tier 0 (己, 甲) then Tier 1 (戊, 乙) — NOT Tier 2/3
    filled = tr.backfill_vocab_vi(vocab, max_new_lookups=4, frequency_map=freq)
    assert filled == 4
    assert called_order == ["己", "甲", "戊", "乙"]
    assert vocab["zh:己"]["meanings_vi"] == ["vi:己"]
    assert vocab["zh:甲"]["meanings_vi"] == ["vi:甲"]
    assert vocab["zh:戊"]["meanings_vi"] == ["vi:戊"]
    assert vocab["zh:乙"]["meanings_vi"] == ["vi:乙"]
    assert vocab["zh:丙"]["meanings_vi"] == []
    assert vocab["zh:丁"]["meanings_vi"] == []
    tr.close()


def test_backfill_en_priority_frequency_and_skips_ascii_numbers_and_long_lemmas(tmp_path: Path):
    tr = TranslatorService(
        cache_path=tmp_path / "cache.sqlite",
        enabled=True,
        target_lang="en",
        request_delay=0.0,
    )
    called: List[str] = []

    def fake_batch(texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        called.extend(texts)
        return {t: f"en:{t}" for t in texts}

    tr.translate_batch = fake_batch  # type: ignore[method-assign]

    long_lemma = "一二三四五六七八九十甲乙丙"  # 13 chars > 12
    assert len(long_lemma) == 13

    vocab = {
        "zh:12345": _stub("12345", "zh", level="HSK1"),
        "zh:OpenAI": _stub("OpenAI", "zh", level="HSK1"),
        f"zh:{long_lemma}": _stub(long_lemma, "zh", level="HSK1"),
        "zh:低频": _stub("低频", "zh", level="HSK2", meanings_vi=["tần suất thấp"]),
        "zh:高频": _stub("高频", "zh", level="HSK2", meanings_vi=["tần suất cao"]),
        "zh:双缺": _stub("双缺", "zh", level=None),
        "zh:双缺级": _stub("双缺级", "zh", level="HSK1"),
        "zh:无级": _stub("无级", "zh", level=None, meanings_vi=["không cấp"]),
    }
    freq = {"zh:低频": 1, "zh:高频": 50, "zh:双缺": 2, "zh:双缺级": 1, "zh:无级": 99}

    filled = tr.backfill_vocab_en(vocab, max_new_lookups=4, frequency_map=freq)
    assert filled == 4
    assert called == ["双缺级", "双缺", "高频", "低频"]
    assert vocab["zh:12345"]["meanings_en"] == []
    assert vocab["zh:OpenAI"]["meanings_en"] == []
    assert vocab[f"zh:{long_lemma}"]["meanings_en"] == []
    assert vocab["zh:无级"]["meanings_en"] == []
    tr.close()


def test_backfill_free_cache_hits_do_not_consume_quota_and_rate_limit_stops_gracefully(tmp_path: Path):
    cache_db = tmp_path / "cache.sqlite"
    vi_tr = TranslatorService(
        cache_path=cache_db,
        enabled=True,
        target_lang="vi",
        request_delay=0.0,
        backends=("gtx",),
    )
    en_tr = TranslatorService(
        cache_path=cache_db,
        enabled=True,
        target_lang="en",
        request_delay=0.0,
        backends=("gtx",),
    )
    vi_tr._cache_put("zh-CN", "缓存词", "từ cache")
    en_tr._cache_put("zh-CN", "缓存词", "cached word")

    vi_called: List[str] = []

    def fake_vi_batch(texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        vi_called.extend(texts)
        return {t: f"vi:{t}" for t in texts}

    vi_tr.translate_batch = fake_vi_batch  # type: ignore[method-assign]

    vocab = {
        "zh:缓存词": _stub("缓存词", "zh", level="HSK1"),
        "zh:新词A": _stub("新词A", "zh", level="HSK1"),
        "zh:新词B": _stub("新词B", "zh", level="HSK1"),
    }
    # Cache hit fills 缓存词 for free; quota=1 still allows 新词A
    filled_vi = vi_tr.backfill_vocab_vi(vocab, max_new_lookups=1)
    assert filled_vi == 2
    assert vocab["zh:缓存词"]["meanings_vi"] == ["từ cache"]
    assert vocab["zh:新词A"]["meanings_vi"] == ["vi:新词A"]
    assert vocab["zh:新词B"]["meanings_vi"] == []
    assert vi_called == ["新词A"]

    # EN backfill also gets free cache hit, then stops gracefully when rate-limited
    en_tr._rate_limited_backends.add("gtx")
    filled_en = en_tr.backfill_vocab_en(vocab, max_new_lookups=5)
    assert filled_en == 1
    assert vocab["zh:缓存词"]["meanings_en"] == ["cached word"]
    assert vocab["zh:新词A"]["meanings_en"] == []

    vi_tr.close()
    en_tr.close()


def test_enrich_vocab_daily_end_to_end_two_days_and_backlog_pruning(tmp_path: Path):
    feed_dir = tmp_path / "docs" / "feed"
    backlog_path = tmp_path / "vocab_backlog.json"
    cache_db = tmp_path / "cache.sqlite"

    # Seed one news pack missing several entries
    news_pack = {
        "schema_version": SCHEMA_VERSION,
        "pack_id": "pack_2026-12-20",
        "generated_at": "2026-12-20T00:00:00Z",
        "articles": [],
        "vocab": {
            "ja:辞書": _stub("辞書", "ja", reading="じしょ", level="N4"),
            "zh:一词": _stub("一词", "zh", reading="yi1ci2", level="HSK1"),
            "zh:二词": _stub("二词", "zh", reading="er4ci2", level="HSK2"),
        },
    }
    validate_content_pack(news_pack)
    write_pack_and_manifest(news_pack, out_dir=feed_dir, pack_date="2026-12-20")

    # Seed backlog with one word that will be enriched on day 1 and one on day 2
    backlog_seed = {
        "zh:一词": _stub("一词", "zh", reading="yi1ci2", level="HSK1"),
        "zh:二词": _stub("二词", "zh", reading="er4ci2", level="HSK2"),
    }
    backlog_path.write_text(json.dumps(backlog_seed, ensure_ascii=False), encoding="utf-8")

    fake_dict = _FakeDictLookup(
        {
            "ja:辞書": _stub(
                "辞書",
                "ja",
                reading="じしょ",
                level="N4",
                meanings_vi=["từ điển"],
                meanings_en=["dictionary"],
            )
        }
    )

    vi_tr = TranslatorService(cache_path=cache_db, enabled=True, target_lang="vi", request_delay=0.0)
    en_tr = TranslatorService(cache_path=cache_db, enabled=True, target_lang="en", request_delay=0.0)

    vi_calls: List[str] = []
    en_calls: List[str] = []

    def fake_vi_batch(texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        vi_calls.extend(texts)
        return {t: f"vi:{t}" for t in texts}

    def fake_en_batch(texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        en_calls.extend(texts)
        return {t: f"en:{t}" for t in texts}

    vi_tr.translate_batch = fake_vi_batch  # type: ignore[method-assign]
    en_tr.translate_batch = fake_en_batch  # type: ignore[method-assign]

    # Day 1: offline dict fills 辞書 (0 quota); quota=1 caps VI to 一词.
    # Because 一词 now has VI (tier 2), EN backfill with quota=1 correctly prioritizes 二词 (still missing both = tier 0).
    res1 = enrich_vocab_daily(
        feed_dir=feed_dir,
        dict_lookup=fake_dict,  # type: ignore[arg-type]
        vi_translator=vi_tr,
        en_translator=en_tr,
        backlog_path=backlog_path,
        max_vi_lookups=1,
        max_en_lookups=1,
        pack_date="2026-12-21",
    )
    assert res1["offline_filled"] == 1
    assert res1["vi_filled"] == 1
    assert res1["en_filled"] == 1
    assert vi_calls == ["一词"]
    assert en_calls == ["二词"]
    assert res1["total_in_patch"] == 3

    patch_path = feed_dir / "packs" / VOCAB_ENRICHMENT_FILENAME
    assert patch_path.exists()
    patch1 = _read_gz_json(patch_path)
    validate_content_pack(patch1)
    assert patch1["pack_id"] == VOCAB_ENRICHMENT_PACK_ID
    assert patch1["vocab"]["ja:辞書"]["meanings_vi"] == ["từ điển"]
    assert patch1["vocab"]["ja:辞書"]["meanings_en"] == ["dictionary"]
    assert patch1["vocab"]["zh:一词"]["meanings_vi"] == ["vi:一词"]
    assert patch1["vocab"]["zh:一词"]["meanings_en"] == []
    assert patch1["vocab"]["zh:二词"]["meanings_vi"] == []
    assert patch1["vocab"]["zh:二词"]["meanings_en"] == ["en:二词"]

    manifest1 = json.loads((feed_dir / "manifest.json").read_text(encoding="utf-8"))
    validate_manifest(manifest1)
    assert any(p["id"] == VOCAB_ENRICHMENT_PACK_ID for p in manifest1["packs"])

    # Both backlog words are still partial after Day 1 -> retained with their updated fields
    bl1 = json.loads(backlog_path.read_text(encoding="utf-8"))
    assert set(bl1.keys()) == {"zh:一词", "zh:二词"}
    assert bl1["zh:一词"]["meanings_vi"] == ["vi:一词"]
    assert bl1["zh:二词"]["meanings_en"] == ["en:二词"]

    # Day 2: fills remaining VI/EN cumulatively (no re-translating already-filled fields) and prunes both
    vi_calls.clear()
    en_calls.clear()
    res2 = enrich_vocab_daily(
        feed_dir=feed_dir,
        dict_lookup=fake_dict,  # type: ignore[arg-type]
        vi_translator=vi_tr,
        en_translator=en_tr,
        backlog_path=backlog_path,
        max_vi_lookups=5,
        max_en_lookups=5,
        pack_date="2026-12-22",
    )
    assert res2["vi_filled"] == 1
    assert res2["en_filled"] == 1
    assert vi_calls == ["en:二词"]
    assert en_calls == ["一词"]
    assert res2["total_in_patch"] == 3

    patch2 = _read_gz_json(patch_path)
    validate_content_pack(patch2)
    assert set(patch2["vocab"].keys()) == {"ja:辞書", "zh:一词", "zh:二词"}
    assert patch2["vocab"]["zh:一词"]["meanings_vi"] == ["vi:一词"]
    assert patch2["vocab"]["zh:一词"]["meanings_en"] == ["en:一词"]
    assert patch2["vocab"]["zh:二词"]["meanings_vi"] == ["vi:en:二词"]
    assert patch2["vocab"]["zh:二词"]["meanings_en"] == ["en:二词"]

    bl2 = json.loads(backlog_path.read_text(encoding="utf-8"))
    assert bl2 == {}

    vi_tr.close()
    en_tr.close()


def test_write_pack_and_manifest_pins_enrichment_pack_beyond_30_news_packs(tmp_path: Path):
    feed_dir = tmp_path / "feed"
    enrichment_pack = {
        "schema_version": SCHEMA_VERSION,
        "pack_id": VOCAB_ENRICHMENT_PACK_ID,
        "generated_at": "2026-11-01T00:00:00Z",
        "articles": [],
        "vocab": {"ja:猫": _stub("猫", "ja", reading="ねこ", level="N5", meanings_vi=["mèo"], meanings_en=["cat"])},
    }
    write_pack_and_manifest(enrichment_pack, out_dir=feed_dir, pack_date="2026-11-01")

    for i in range(35):
        day_str = f"2026-12-{i + 1:02d}"
        news = {
            "schema_version": SCHEMA_VERSION,
            "pack_id": f"pack_{day_str}",
            "generated_at": f"{day_str}T00:00:00Z",
            "articles": [],
            "vocab": {},
        }
        write_pack_and_manifest(news, out_dir=feed_dir, pack_date=day_str)

    manifest = json.loads((feed_dir / "manifest.json").read_text(encoding="utf-8"))
    validate_manifest(manifest)
    ids = [p["id"] for p in manifest["packs"]]
    assert ids[0] == VOCAB_ENRICHMENT_PACK_ID
    assert len([pid for pid in ids if pid != VOCAB_ENRICHMENT_PACK_ID]) == 30
    assert len(ids) == 31


def test_export_book_vocab_backlog_exports_only_minimal_headword_stubs(tmp_path: Path):
    books_dir = tmp_path / "books_out"
    backlog_path = tmp_path / "vocab_backlog.json"

    secret_title = "SECRET_BOOK_TITLE_DO_NOT_LEAK"
    secret_prose = "PRIVATE_CHAPTER_PROSE_NEVER_EXPORT_THIS_SENTENCE"

    book_pack = {
        "schema_version": SCHEMA_VERSION,
        "pack_type": "book",
        "generated_at": "2026-12-20T00:00:00Z",
        "book": {
            "id": "book_0123456789ab",
            "title": secret_title,
            "author": "SECRET_AUTHOR",
            "language": "zh",
            "script": "zh-Hans",
            "description": "SECRET_DESCRIPTION",
            "chapter_count": 1,
            "created_at": "2026-12-20T00:00:00Z",
        },
        "chapters": [
            {
                "title": "SECRET_CHAPTER_TITLE",
                "paragraphs": [{"text": secret_prose}],
            }
        ],
        "vocab": {
            "zh:冒险": {
                **_stub("冒险", "zh", reading="mao4xian3", level="HSK4"),
                "example_sentence": secret_prose,
                "book_title": secret_title,
            },
            "zh:完整": _stub(
                "完整",
                "zh",
                reading="wan2zheng3",
                level="HSK4",
                meanings_vi=["hoàn chỉnh"],
                meanings_en=["complete"],
            ),
            "zh:999": _stub("999", "zh", level=None),
        },
    }
    _write_gz_json(books_dir / "book_0123456789ab.book.json.gz", book_pack)

    count = export_book_vocab_backlog(books_dir=books_dir, backlog_path=backlog_path)
    assert count == 1

    raw_text = backlog_path.read_text(encoding="utf-8")
    assert secret_title not in raw_text
    assert secret_prose not in raw_text
    assert "SECRET_AUTHOR" not in raw_text
    assert "SECRET_DESCRIPTION" not in raw_text
    assert "SECRET_CHAPTER_TITLE" not in raw_text

    data = json.loads(raw_text)
    assert list(data.keys()) == ["zh:冒险"]
    assert set(data["zh:冒险"].keys()) == set(VOCAB_STUB_FIELDS)


def test_enrich_vocab_daily_skips_write_when_nothing_new_enriched(tmp_path: Path):
    feed_dir = tmp_path / "feed"
    cache_db = tmp_path / "trans_cache.sqlite"
    backlog_path = tmp_path / "vocab_backlog.json"

    news_pack = {
        "schema_version": SCHEMA_VERSION,
        "pack_id": "pack_2026-12-20",
        "generated_at": "2026-12-20T00:00:00Z",
        "articles": [],
        "vocab": {
            "zh:已完": _stub(
                "已完",
                "zh",
                reading="yi3wan2",
                level="HSK3",
                meanings_vi=["đã xong"],
                meanings_en=["done"],
            ),
            "zh:缺词": _stub("缺词", "zh", reading="que1ci2", level="HSK4"),
        },
    }
    _write_gz_json(feed_dir / "packs" / "pack_2026-12-20.json.gz", news_pack)
    existing_patch = {
        "schema_version": SCHEMA_VERSION,
        "pack_id": VOCAB_ENRICHMENT_PACK_ID,
        "generated_at": "2026-12-20T01:00:00Z",
        "articles": [],
        "vocab": {
            "zh:已完": _stub(
                "已完",
                "zh",
                reading="yi3wan2",
                level="HSK3",
                meanings_vi=["đã xong"],
                meanings_en=["done"],
            ),
        },
    }
    write_pack_and_manifest(existing_patch, out_dir=feed_dir, pack_date="2026-12-20")

    patch_path = feed_dir / "packs" / VOCAB_ENRICHMENT_FILENAME
    manifest_path = feed_dir / "manifest.json"
    orig_patch_bytes = patch_path.read_bytes()
    orig_manifest_text = manifest_path.read_text(encoding="utf-8")

    # Case 1: translator disabled / rate-limited -> 0 new meanings -> no-op
    vi_tr = TranslatorService(cache_path=cache_db, enabled=False, target_lang="vi", request_delay=0.0)
    res_disabled = enrich_vocab_daily(
        feed_dir=feed_dir,
        dict_lookup=_FakeDictLookup({}),  # type: ignore[arg-type]
        vi_translator=vi_tr,
        backlog_path=backlog_path,
        max_vi_lookups=50,
        max_en_lookups=50,
        pack_date="2026-12-29",
    )
    assert res_disabled["wrote_patch"] is False
    assert res_disabled["offline_filled"] == 0
    assert res_disabled["vi_filled"] == 0
    assert res_disabled["en_filled"] == 0
    assert patch_path.read_bytes() == orig_patch_bytes
    assert manifest_path.read_text(encoding="utf-8") == orig_manifest_text

    # Case 2: all entries fully enriched (scanned_missing == 0) -> no-op
    _write_gz_json(
        feed_dir / "packs" / "pack_2026-12-20.json.gz",
        {
            **news_pack,
            "vocab": {"zh:已完": news_pack["vocab"]["zh:已完"]},
        },
    )
    res_done = enrich_vocab_daily(
        feed_dir=feed_dir,
        dict_lookup=_FakeDictLookup({}),  # type: ignore[arg-type]
        vi_translator=vi_tr,
        backlog_path=backlog_path,
        max_vi_lookups=50,
        max_en_lookups=50,
        pack_date="2026-12-29",
    )
    assert res_done["scanned_missing"] == 0
    assert res_done["wrote_patch"] is False
    assert patch_path.read_bytes() == orig_patch_bytes
    assert manifest_path.read_text(encoding="utf-8") == orig_manifest_text
    vi_tr.close()


def test_enrich_vocab_cli_parse_args_and_main(tmp_path: Path):
    from pipeline import enrich_vocab

    args = enrich_vocab.parse_args(
        [
            "--feed-dir",
            str(tmp_path / "feed"),
            "--backlog",
            str(tmp_path / "backlog.json"),
            "--vi-quota",
            "120",
            "--en-quota",
            "150",
            "--no-translate",
            "--no-auto-dict",
            "--date",
            "2026-12-29",
        ]
    )
    assert args.vi_quota == 120
    assert args.en_quota == 150
    assert args.no_translate is True
    assert args.no_auto_dict is True
    assert args.date == "2026-12-29"

    feed_dir = tmp_path / "feed"
    _write_gz_json(
        feed_dir / "packs" / "pack_2026-12-29.json.gz",
        {
            "schema_version": SCHEMA_VERSION,
            "pack_id": "pack_2026-12-29",
            "generated_at": "2026-12-29T00:00:00Z",
            "articles": [],
            "vocab": {},
        },
    )
    rc = enrich_vocab.main(
        [
            "--feed-dir",
            str(feed_dir),
            "--backlog",
            str(tmp_path / "backlog.json"),
            "--no-translate",
            "--no-auto-dict",
        ]
    )
    assert rc == 0


def test_rebuild_manifest_from_packs_pins_enrichment_and_caps_news(tmp_path: Path):
    from pipeline.src.packager import rebuild_manifest_from_packs

    feed_dir = tmp_path / "feed"
    packs_dir = feed_dir / "packs"
    _write_gz_json(
        packs_dir / f"{VOCAB_ENRICHMENT_PACK_ID}.json.gz",
        {
            "schema_version": SCHEMA_VERSION,
            "pack_id": VOCAB_ENRICHMENT_PACK_ID,
            "generated_at": "2026-12-31T02:43:00Z",
            "articles": [],
            "vocab": {
                "ja:猫": _stub("猫", "ja", reading="ねこ", level="N5", meanings_vi=["mèo"], meanings_en=["cat"])
            },
        },
    )
    for day in range(1, 35):
        date_str = f"2026-12-{day:02d}"
        _write_gz_json(
            packs_dir / f"pack_{date_str}.json.gz",
            {
                "schema_version": SCHEMA_VERSION,
                "pack_id": f"pack_{date_str}",
                "generated_at": f"{date_str}T02:00:00Z",
                "articles": [],
                "vocab": {},
            },
        )

    manifest_path = rebuild_manifest_from_packs(feed_dir, max_packs_in_manifest=30)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_manifest(manifest)

    ids = [p["id"] for p in manifest["packs"]]
    assert ids[0] == VOCAB_ENRICHMENT_PACK_ID
    assert manifest["packs"][0]["date"] == "2026-12-31"
    news_ids = ids[1:]
    assert len(news_ids) == 30
    assert news_ids[0] == "pack_2026-12-34"
    assert news_ids[-1] == "pack_2026-12-05"

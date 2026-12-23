"""Tests for Packager schema compliance, .json.gz round-trip, manifest, and SQLite translation cache."""
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path

from pipeline.src.models import RawArticle, validate_content_pack, validate_manifest
from pipeline.src.packager import (
    Packager,
    build_demo_articles,
    compute_level_summary,
    write_pack_and_manifest,
)
from pipeline.src.translator import TranslatorService


def test_packager_schema_and_gzip_roundtrip(tmp_path: Path):
    cache_db = tmp_path / "trans_cache.sqlite"
    translator = TranslatorService(cache_path=cache_db, enabled=False)
    # Seed SQLite cache directly to verify offline cached lookup
    translator._cache_put("ja", "日本政府、環境技術と企業投資の拡大計画を発表", "Chính phủ Nhật Bản công bố kế hoạch mở rộng")
    translator._cache_put("zh-CN", "人工智能推动企业创新与经济稳定增长", "AI thúc đẩy đổi mới doanh nghiệp")
    translator._cache_put("zh-TW", "台灣企業加速投資人工智能與綠色能源", "Doanh nghiệp Đài Loan tăng tốc đầu tư AI")

    packager = Packager(translator=translator)
    articles = build_demo_articles()
    pack = packager.build_pack(articles, pack_date="2026-12-22", backfill_vocab_limit=0)
    validate_content_pack(pack)

    # Verify zh-Hans and zh-Hant articles share canonical vocab key "zh:企业"
    assert "zh:企业" in pack["vocab"]
    assert "zh:企業" not in pack["vocab"]
    assert pack["vocab"]["zh:企业"]["simplified"] == "企业"
    assert pack["vocab"]["zh:企业"]["traditional"] == "企業"
    assert pack["vocab"]["zh:企业"]["han_viet"] == "XÍ NGHIỆP"

    # Verify Traditional article preserves Traditional surface form while linking to zh:企业
    udn_art = next(a for a in pack["articles"] if a["source_id"] == "udn")
    udn_tokens = udn_art["paragraphs"][0]["sentences"][0]["tokens"]
    trad_tok = next((t for t in udn_tokens if t["s"] == "投資"), None)
    assert trad_tok is not None
    assert trad_tok["vid"] == "zh:投资"
    assert trad_tok["l"] == "投资"

    # Verify cached Vietnamese titles were populated
    asahi_art = next(a for a in pack["articles"] if a["source_id"] == "asahi")
    assert asahi_art["title_vi"] == "Chính phủ Nhật Bản công bố kế hoạch mở rộng"

    # Write gzipped pack + manifest + sample JSON
    feed_dir = tmp_path / "feed"
    sample_path = tmp_path / "sample_pack.json"
    gz_path, manifest_path = write_pack_and_manifest(pack, out_dir=feed_dir, sample_out=sample_path)

    assert gz_path.exists()
    assert manifest_path.exists()
    assert sample_path.exists()

    # Validate manifest
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_manifest(manifest)
    pmeta = manifest["packs"][0]
    gz_bytes = gz_path.read_bytes()
    assert pmeta["sha256"] == hashlib.sha256(gz_bytes).hexdigest()
    assert pmeta["size_bytes"] == len(gz_bytes)
    assert pmeta["article_count"] == 3
    assert set(pmeta["languages"]) == {"ja", "zh-Hans", "zh-Hant"}

    # Gunzip round-trip equality
    decoded = json.loads(gzip.decompress(gz_bytes).decode("utf-8"))
    validate_content_pack(decoded)
    assert decoded["pack_id"] == pack["pack_id"]
    assert len(decoded["articles"]) == len(pack["articles"])
    assert len(decoded["vocab"]) == len(pack["vocab"])

    # Verify SQLite persistence across fresh instance
    translator.close()
    tr2 = TranslatorService(cache_path=cache_db, enabled=False)
    assert tr2.translate("人工智能推动企业创新与经济稳定增长", src_lang="zh-Hans") == "AI thúc đẩy đổi mới doanh nghiệp"
    tr2.close()


def test_compute_level_summary_canonical_order_percentages_and_tiebreak():
    # Chinese canonical ordering + percentages rounded to 1 decimal
    zh_summary = compute_level_summary(
        Counter({"HSK7-9": 52, "HSK3": 81, "HSK1": 55, "HSK6": 30, "HSK2": 65, "HSK5": 31, "HSK4": 38}),
        language="zh",
    )
    assert list(zh_summary["counts"].keys()) == ["HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9"]
    assert list(zh_summary["percentages"].keys()) == ["HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9"]
    assert zh_summary["total_leveled"] == 352
    assert zh_summary["dominant"] == "HSK3"
    assert zh_summary["percentages"]["HSK1"] == 15.6
    assert zh_summary["percentages"]["HSK3"] == 23.0
    assert zh_summary["percentages"]["HSK7-9"] == 14.8

    # Tie-breaker favors higher/harder level (N2 over N3; HSK7-9 over HSK2)
    ja_tie = compute_level_summary(Counter({"N5": 1, "N3": 4, "N2": 4}), language="ja")
    assert list(ja_tie["counts"].keys()) == ["N5", "N3", "N2"]
    assert ja_tie["dominant"] == "N2"
    assert ja_tie["total_leveled"] == 9
    assert ja_tie["percentages"] == {"N5": 11.1, "N3": 44.4, "N2": 44.4}

    zh_tie = compute_level_summary(Counter({"HSK2": 5, "HSK7-9": 5}), language="zh")
    assert zh_tie["dominant"] == "HSK7-9"
    assert zh_tie["percentages"] == {"HSK2": 50.0, "HSK7-9": 50.0}

    # Empty counts
    assert compute_level_summary(Counter(), language="ja") == {
        "dominant": None,
        "total_leveled": 0,
        "counts": {},
        "percentages": {},
    }


def test_level_summary_deduplicates_by_unique_vid():
    # Repeat "的" (HSK1) many times alongside distinct HSK3 words
    raw = RawArticle(
        source_id="thepaper",
        source_name="澎湃新闻",
        language="zh",
        script="zh-Hans",
        url="https://www.thepaper.cn/demo/dedup-test",
        published_at="2026-12-23T00:00:00Z",
        title="经济的稳定发展",
        paragraphs=[
            "的的的的的的的的的的。经济的发展和企业的投资以及环境的变化。"
        ],
    )
    packager = Packager(translator=None)
    pack = packager.build_pack([raw], pack_date="2026-12-23", backfill_vocab_limit=0)
    validate_content_pack(pack)
    art = pack["articles"][0]
    ls = art["level_summary"]
    assert ls["total_leveled"] == sum(ls["counts"].values())
    # Count unique leveled vids from tokens and verify exact match
    unique_vids = {}
    for para in art["paragraphs"]:
        for sent in para["sentences"]:
            for tok in sent["tokens"]:
                if tok["vid"] and tok["lvl"]:
                    unique_vids[tok["vid"]] = tok["lvl"]
    expected = Counter(unique_vids.values())
    assert ls["counts"] == dict(
        sorted(
            expected.items(),
            key=lambda kv: ["HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9"].index(kv[0]),
        )
    )
    assert ls["total_leveled"] == len(unique_vids)
    assert ls["dominant"] != "HSK1" or expected["HSK1"] == max(expected.values())

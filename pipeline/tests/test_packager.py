"""Tests for Packager schema compliance, .json.gz round-trip, manifest, and SQLite translation cache."""
import gzip
import hashlib
import json
from pathlib import Path

from pipeline.src.models import validate_content_pack, validate_manifest
from pipeline.src.packager import Packager, build_demo_articles, write_pack_and_manifest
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

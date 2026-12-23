"""Data models and schema validators matching the locked shared contract."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


SCHEMA_VERSION = 1

VALID_SOURCES = {"asahi", "mainichi", "jiji", "sankei", "thepaper", "infzm", "zaobao", "udn"}
VALID_LANGUAGES = {"ja", "zh"}
VALID_SCRIPTS = {"ja", "zh-Hans", "zh-Hant"}
VALID_LEVELS = {
    "N5", "N4", "N3", "N2", "N1",
    "HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9",
}


@dataclass
class RawArticle:
    source_id: str
    source_name: str
    language: str
    script: str
    url: str
    published_at: str
    title: str
    paragraphs: List[str] = field(default_factory=list)


def validate_manifest(manifest: Dict[str, Any]) -> None:
    """Validate manifest.json strictly against the locked shared contract."""
    assert manifest.get("schema_version") == SCHEMA_VERSION, "Invalid manifest schema_version"
    assert isinstance(manifest.get("updated_at"), str) and manifest["updated_at"], "Missing updated_at"
    packs = manifest.get("packs")
    assert isinstance(packs, list), "manifest.packs must be a list"
    for p in packs:
        for key in ("id", "date", "url", "sha256", "article_count", "size_bytes", "languages"):
            assert key in p, f"Manifest pack missing field: {key}"
        assert p["id"].startswith("pack_"), f"Invalid pack id: {p['id']}"
        assert isinstance(p["article_count"], int) and p["article_count"] >= 0
        assert isinstance(p["size_bytes"], int) and p["size_bytes"] > 0
        assert isinstance(p["languages"], list)
        assert len(p["sha256"]) == 64


def validate_content_pack(pack: Dict[str, Any]) -> None:
    """Validate a ContentPack JSON dict strictly against the locked shared contract."""
    assert pack.get("schema_version") == SCHEMA_VERSION, "Invalid pack schema_version"
    assert isinstance(pack.get("pack_id"), str) and pack["pack_id"].startswith("pack_")
    assert isinstance(pack.get("generated_at"), str) and pack["generated_at"]
    articles = pack.get("articles")
    vocab = pack.get("vocab")
    assert isinstance(articles, list), "articles must be a list"
    assert isinstance(vocab, dict), "vocab must be a dict"

    for vkey, entry in vocab.items():
        assert vkey.startswith(("ja:", "zh:")), f"Invalid vocab key prefix: {vkey}"
        for field_name in (
            "lemma", "language", "reading", "simplified", "traditional",
            "han_viet", "level", "pos", "meanings_vi", "meanings_en",
        ):
            assert field_name in entry, f"Vocab {vkey} missing field: {field_name}"
        assert entry["language"] in VALID_LANGUAGES
        if entry["language"] == "ja":
            assert vkey == f"ja:{entry['lemma']}", f"JA vocab key mismatch: {vkey}"
        else:
            assert entry["simplified"] is not None, f"ZH vocab {vkey} missing simplified"
            assert vkey == f"zh:{entry['simplified']}", f"ZH vocab key mismatch: {vkey}"
        if entry["level"] is not None:
            assert entry["level"] in VALID_LEVELS, f"Invalid level {entry['level']} for {vkey}"
        assert isinstance(entry["meanings_vi"], list)
        assert isinstance(entry["meanings_en"], list)

    for art in articles:
        for field_name in (
            "id", "source_id", "source_name", "language", "script", "url",
            "published_at", "title", "title_vi", "level_summary", "paragraphs",
        ):
            assert field_name in art, f"Article missing field: {field_name}"
        assert art["source_id"] in VALID_SOURCES, f"Invalid source_id: {art['source_id']}"
        assert art["language"] in VALID_LANGUAGES
        assert art["script"] in VALID_SCRIPTS
        assert isinstance(art["id"], str) and len(art["id"]) == 40
        ls = art["level_summary"]
        assert "dominant" in ls and "counts" in ls and isinstance(ls["counts"], dict)
        if "total_leveled" in ls:
            assert isinstance(ls["total_leveled"], int) and ls["total_leveled"] >= 0
        if "percentages" in ls:
            assert isinstance(ls["percentages"], dict)
            for lvl_k, pct_v in ls["percentages"].items():
                assert lvl_k in VALID_LEVELS, f"Invalid level in percentages: {lvl_k}"
                assert isinstance(pct_v, (int, float)) and 0.0 <= pct_v <= 100.0
        for p_idx, para in enumerate(art["paragraphs"]):
            assert para["index"] == p_idx
            assert isinstance(para["text"], str) and para["text"]
            assert isinstance(para["translation_vi"], str)
            assert isinstance(para["sentences"], list) and len(para["sentences"]) >= 1
            for s_idx, sent in enumerate(para["sentences"]):
                assert sent["index"] == s_idx
                assert isinstance(sent["text"], str) and sent["text"]
                assert isinstance(sent["translation_vi"], str)
                assert isinstance(sent["tokens"], list)
                for tok in sent["tokens"]:
                    for tf in ("s", "l", "r", "p", "lvl", "vid"):
                        assert tf in tok, f"Token missing {tf}: {tok}"
                    assert isinstance(tok["p"], bool)
                    if tok["lvl"] is not None:
                        assert tok["lvl"] in VALID_LEVELS, f"Invalid token lvl: {tok['lvl']}"
                    if tok["p"]:
                        assert tok["r"] == ""
                        assert tok["vid"] is None
                    elif tok["vid"] is not None:
                        assert tok["vid"] in vocab, f"Token references missing vocab key: {tok['vid']}"

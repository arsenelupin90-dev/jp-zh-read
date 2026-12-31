"""Data models and schema validators matching the locked shared contract."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


SCHEMA_VERSION = 1

VALID_SOURCES = {"asahi", "jiji", "sankei", "thepaper", "infzm", "zaobao", "udn", "nachrichtenleicht", "ndr_leicht"}
VALID_LANGUAGES = {"ja", "zh", "de"}
VALID_SCRIPTS = {"ja", "zh-Hans", "zh-Hant", "de"}
VALID_LEVELS = {
    "N5", "N4", "N3", "N2", "N1",
    "HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9",
    "A1", "A2", "B1", "B2", "C1", "C2",
}
VALID_ANALYSIS_SOURCES = {"offline", "ai"}
_BOOK_ID_RE = re.compile(r"^book_[0-9a-f]{12}$")
_BOOK_CHAPTER_ID_RE = re.compile(r"^book_[0-9a-f]{12}_ch_\d{3,}$")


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
        assert vkey.startswith(("ja:", "zh:", "de:")), f"Invalid vocab key prefix: {vkey}"
        for field_name in (
            "lemma", "language", "reading", "simplified", "traditional",
            "han_viet", "level", "pos", "meanings_vi", "meanings_en",
        ):
            assert field_name in entry, f"Vocab {vkey} missing field: {field_name}"
        assert entry["language"] in VALID_LANGUAGES
        if entry["language"] == "ja":
            assert vkey == f"ja:{entry['lemma']}", f"JA vocab key mismatch: {vkey}"
        elif entry["language"] == "de":
            assert vkey == f"de:{entry['lemma']}", f"DE vocab key mismatch: {vkey}"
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
                if "analysis" in sent and sent["analysis"] is not None:
                    validate_sentence_analysis(sent["analysis"])


def validate_sentence_analysis(analysis: Dict[str, Any]) -> None:
    """Validate optional SentenceAnalysis dict against the locked shared contract."""
    assert isinstance(analysis, dict), "analysis must be a dict"
    for field_name in ("reading_full", "translation_vi", "clauses", "grammar_points", "source"):
        assert field_name in analysis, f"analysis missing field: {field_name}"
    assert isinstance(analysis["reading_full"], str), "analysis.reading_full must be a str"
    assert isinstance(analysis["translation_vi"], str), "analysis.translation_vi must be a str"
    assert analysis["source"] in VALID_ANALYSIS_SOURCES, f"Invalid analysis.source: {analysis['source']}"

    clauses = analysis["clauses"]
    assert isinstance(clauses, list), "analysis.clauses must be a list"
    for clause in clauses:
        assert isinstance(clause, dict), "clause must be a dict"
        for cf in ("text", "role", "meaning_vi"):
            assert cf in clause and isinstance(clause[cf], str), f"clause field {cf} must be str"

    grammar_points = analysis["grammar_points"]
    assert isinstance(grammar_points, list), "analysis.grammar_points must be a list"
    for gp in grammar_points:
        assert isinstance(gp, dict), "grammar_point must be a dict"
        assert "pattern" in gp and isinstance(gp["pattern"], str), "grammar_point.pattern must be str"
        assert "explanation" in gp and isinstance(gp["explanation"], str), "grammar_point.explanation must be str"
        assert "level" in gp, "grammar_point missing level"
        if gp["level"] is not None:
            assert gp["level"] in VALID_LEVELS, f"Invalid grammar_point.level: {gp['level']}"


def _validate_vocab_dict(vocab: Any) -> Dict[str, Any]:
    assert isinstance(vocab, dict), "vocab must be a dict"
    for vkey, entry in vocab.items():
        assert vkey.startswith(("ja:", "zh:", "de:")), f"Invalid vocab key prefix: {vkey}"
        for field_name in (
            "lemma", "language", "reading", "simplified", "traditional",
            "han_viet", "level", "pos", "meanings_vi", "meanings_en",
        ):
            assert field_name in entry, f"Vocab {vkey} missing field: {field_name}"
        assert entry["language"] in VALID_LANGUAGES
        if entry["language"] == "ja":
            assert vkey == f"ja:{entry['lemma']}", f"JA vocab key mismatch: {vkey}"
        elif entry["language"] == "de":
            assert vkey == f"de:{entry['lemma']}", f"DE vocab key mismatch: {vkey}"
        else:
            assert entry["simplified"] is not None, f"ZH vocab {vkey} missing simplified"
            assert vkey == f"zh:{entry['simplified']}", f"ZH vocab key mismatch: {vkey}"
        if entry["level"] is not None:
            assert entry["level"] in VALID_LEVELS, f"Invalid level {entry['level']} for {vkey}"
        assert isinstance(entry["meanings_vi"], list)
        assert isinstance(entry["meanings_en"], list)
    return vocab


def validate_books_manifest(manifest: Dict[str, Any]) -> None:
    """Validate books_manifest.json strictly against the locked shared contract."""
    assert manifest.get("schema_version") == SCHEMA_VERSION, "Invalid books manifest schema_version"
    assert isinstance(manifest.get("updated_at"), str) and manifest["updated_at"], "Missing updated_at"
    books = manifest.get("books")
    assert isinstance(books, list), "books_manifest.books must be a list"
    for b in books:
        for key in (
            "id", "title", "author", "language", "script",
            "chapter_count", "url", "sha256", "size_bytes",
        ):
            assert key in b, f"Books manifest entry missing field: {key}"
        assert isinstance(b["id"], str) and _BOOK_ID_RE.match(b["id"]), f"Invalid book id: {b['id']}"
        assert isinstance(b["title"], str) and b["title"], "Book title must be non-empty str"
        assert isinstance(b["author"], str), "Book author must be str"
        assert b["language"] in VALID_LANGUAGES, f"Invalid book language: {b['language']}"
        assert b["script"] in VALID_SCRIPTS, f"Invalid book script: {b['script']}"
        assert isinstance(b["chapter_count"], int) and b["chapter_count"] >= 0
        assert isinstance(b["url"], str) and b["url"].endswith(".book.json.gz"), f"Invalid book url: {b['url']}"
        assert isinstance(b["sha256"], str) and len(b["sha256"]) == 64
        assert isinstance(b["size_bytes"], int) and b["size_bytes"] > 0


def validate_book_pack(pack: Dict[str, Any]) -> None:
    """Validate a BookPack JSON dict strictly against the locked shared contract."""
    assert pack.get("schema_version") == SCHEMA_VERSION, "Invalid book pack schema_version"
    assert pack.get("pack_type") == "book", "BookPack pack_type must be 'book'"
    assert isinstance(pack.get("generated_at"), str) and pack["generated_at"], "Missing generated_at"

    book = pack.get("book")
    assert isinstance(book, dict), "book must be a dict"
    for key in (
        "id", "title", "author", "language", "script",
        "description", "chapter_count", "created_at",
    ):
        assert key in book, f"book missing field: {key}"
    book_id = book["id"]
    assert isinstance(book_id, str) and _BOOK_ID_RE.match(book_id), f"Invalid book.id: {book_id}"
    assert isinstance(book["title"], str) and book["title"], "book.title must be non-empty str"
    assert isinstance(book["author"], str)
    assert book["language"] in VALID_LANGUAGES
    assert book["script"] in VALID_SCRIPTS
    assert isinstance(book["description"], str)
    assert isinstance(book["chapter_count"], int) and book["chapter_count"] >= 0
    assert isinstance(book["created_at"], str) and book["created_at"]

    chapters = pack.get("chapters")
    assert isinstance(chapters, list), "chapters must be a list"
    assert book["chapter_count"] == len(chapters), "book.chapter_count mismatch with len(chapters)"
    vocab = _validate_vocab_dict(pack.get("vocab"))

    for expected_idx, ch in enumerate(chapters, start=1):
        for field_name in (
            "id", "book_id", "chapter_index", "source_id", "source_name",
            "language", "script", "url", "published_at", "title", "title_vi",
            "level_summary", "paragraphs",
        ):
            assert field_name in ch, f"Chapter missing field: {field_name}"
        assert isinstance(ch["id"], str) and _BOOK_CHAPTER_ID_RE.match(ch["id"]), f"Invalid chapter id: {ch['id']}"
        assert ch["id"] == f"{book_id}_ch_{expected_idx:03d}", f"Chapter id mismatch: {ch['id']}"
        assert ch["book_id"] == book_id
        assert ch["chapter_index"] == expected_idx
        assert ch["source_id"] == "book"
        assert ch["source_name"] == book["title"]
        assert ch["language"] == book["language"]
        assert ch["script"] == book["script"]
        assert ch["url"] == f"book://{book_id}/chapter/{expected_idx}"
        assert isinstance(ch["published_at"], str)
        assert isinstance(ch["title"], str)
        assert isinstance(ch["title_vi"], str)

        ls = ch["level_summary"]
        assert "dominant" in ls and "counts" in ls and isinstance(ls["counts"], dict)
        if "total_leveled" in ls:
            assert isinstance(ls["total_leveled"], int) and ls["total_leveled"] >= 0
        if "percentages" in ls:
            assert isinstance(ls["percentages"], dict)
            for lvl_k, pct_v in ls["percentages"].items():
                assert lvl_k in VALID_LEVELS, f"Invalid level in percentages: {lvl_k}"
                assert isinstance(pct_v, (int, float)) and 0.0 <= pct_v <= 100.0

        for p_idx, para in enumerate(ch["paragraphs"]):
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
                if "analysis" in sent and sent["analysis"] is not None:
                    validate_sentence_analysis(sent["analysis"])

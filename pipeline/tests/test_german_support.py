"""Tests for German (de) NLP, dictionary, grammar, scraping, packaging, enrichment, and book extraction."""
from __future__ import annotations

import json
from pathlib import Path

from pipeline.src.books.extractor import _is_chapter_heading, detect_language_and_script
from pipeline.src.dictionaries.lookup import BUILTIN_DE, DictionaryLookup
from pipeline.src.models import RawArticle, validate_content_pack, validate_sentence_analysis
from pipeline.src.nlp.de_analyzer import (
    GermanAnalyzer,
    normalize_de_lemma,
    split_sentences_de,
    strip_mediopunkt,
    tokenize_de,
)
from pipeline.src.nlp.sentence_analyzer import (
    DE_GRAMMAR_RULES,
    analyze_sentence_offline,
    detect_grammar_points,
)
from pipeline.src.packager import Packager, should_exclude_from_vocab
from pipeline.src.scrapers.cleaner import extract_clean_article, is_noise_paragraph
from pipeline.src.vocab_enricher import _is_enrichable_stub, _make_stub, _offline_relookup_entry


def test_de_sentence_splitter_abbreviations_dates_and_decimals():
    text = (
        "Am 31. Dezember kostet das Ticket z.B. 3,5 Euro bzw. 3.500 Cent. "
        "Das heißt d.h. viele Menschen reisen ab. "
        "Dr. Müller erklärt das genau!"
    )
    sents = split_sentences_de(text)
    assert len(sents) == 3
    assert "31. Dezember" in sents[0]
    assert "z.B. 3,5 Euro" in sents[0]
    assert "bzw. 3.500 Cent." in sents[0]
    assert sents[1].startswith("Das heißt d.h.")
    assert sents[2] == "Dr. Müller erklärt das genau!"


def test_de_tokenizer_umlauts_eszett_mediopunkt_and_lemma():
    sample = "Die große Straße und Computer·programmen sind für Äpfel, Öl und Übungen wichtig."
    tokens = tokenize_de(sample)
    words = [t for t in tokens if not t.is_punct]
    surfaces = [t.surface for t in words]

    assert "große" in surfaces
    assert "Straße" in surfaces
    assert "Computer·programmen" in surfaces
    assert "Äpfel" in surfaces
    assert "Öl" in surfaces
    assert "Übungen" in surfaces

    comp = next(t for t in words if t.surface == "Computer·programmen")
    assert comp.lemma == "Computerprogrammen"
    assert comp.reading == ""
    assert strip_mediopunkt("Computer·programmen") == "Computerprogrammen"

    # Irregular & plural lemma normalization
    assert normalize_de_lemma("sind") == "sein"
    assert normalize_de_lemma("große") == "groß"
    assert normalize_de_lemma("Menschen") == "Mensch"
    assert normalize_de_lemma("Stra·ßen") == "Straße"

    # Whitespace & punctuation handling
    punct_tokens = tokenize_de("  Hallo, Welt!  ")
    assert [t.surface for t in punct_tokens] == ["Hallo", ",", "Welt", "!"]
    assert [t.is_punct for t in punct_tokens] == [False, True, False, True]


def test_de_dictionary_builtin_and_lookup_fallbacks():
    assert len(BUILTIN_DE) >= 100
    valid_cefr = {"A1", "A2", "B1", "B2", "C1", "C2"}
    for word, meta in BUILTIN_DE.items():
        assert word
        assert meta["level"] in valid_cefr
        assert meta["meanings_vi"]
        assert meta["meanings_en"]

    lookup = DictionaryLookup()

    # Exact lookup
    exact = lookup.lookup_de("Straße")
    assert exact["language"] == "de"
    assert exact["lemma"] == "Straße"
    assert exact["level"] == "A1"
    assert exact["meanings_vi"]
    assert exact["meanings_en"]
    assert exact["han_viet"] is None

    # Lowercase lookup
    lower = lookup.lookup_de("regierung")
    assert lower["lemma"] == "Regierung"
    assert lower["level"] == "B1"

    # Mediopunkt-stripped lookup
    medio = lookup.lookup_de("Regie·rung")
    assert medio["lemma"] == "Regierung"
    assert medio["level"] == "B1"

    # Simple inflection / plural fallback
    inflected_verb = lookup.lookup_de("macht")
    assert inflected_verb["lemma"] == "machen"
    assert inflected_verb["level"] == "A1"

    plural_noun = lookup.lookup_de("Schulen")
    assert plural_noun["lemma"] == "Schule"
    assert plural_noun["level"] == "A1"

    medio_plural = lookup.lookup_de("Pro·grammen")
    assert medio_plural["lemma"] == "Programm"
    assert medio_plural["level"] == "A2"


def test_de_grammar_rules_and_offline_sentence_analysis():
    assert len(DE_GRAMMAR_RULES) >= 20
    sentence = (
        "Viele Menschen wollen heute mehr lernen, weil sie eine neue Arbeit haben "
        "und sie haben das Buch gekauft, um besser zu sprechen."
    )
    points = detect_grammar_points(sentence, language="de", script="de")
    patterns = " | ".join(p["pattern"] for p in points).lower()

    assert "weil" in patterns
    assert "zu + infinitiv" in patterns or "um ... zu" in patterns
    assert "perfekt" in patterns
    assert "modalverb" in patterns

    analyzer = GermanAnalyzer()
    toks = [
        {"s": t.surface, "l": t.lemma, "r": "", "p": t.is_punct, "lvl": None, "vid": None}
        for t in analyzer.tokenize(sentence)
    ]
    analysis = analyze_sentence_offline(
        sentence_text=sentence,
        tokens=toks,
        language="de",
        translation_vi="Nhiều người muốn học nhiều hơn hôm nay.",
        script="de",
    )
    validate_sentence_analysis(analysis)
    assert analysis["source"] == "offline"
    assert analysis["reading_full"] == sentence
    assert len(analysis["clauses"]) >= 2


def test_sources_json_and_german_cleaner_noise_rules():
    sources_path = Path(__file__).resolve().parents[1] / "config" / "sources.json"
    data = json.loads(sources_path.read_text(encoding="utf-8"))
    source_ids = {s["id"] for s in data["sources"]}

    assert "nachrichtenleicht" in source_ids
    assert "ndr_leicht" in source_ids
    assert "dw" not in source_ids

    assert is_noise_paragraph("Der Link wurde in die Zwischenablage kopiert.", language="de") is True
    assert is_noise_paragraph("Podcast hören", language="de") is True
    assert is_noise_paragraph("Die Straße ist lang.", language="de") is False

    html = """
    <html><head><title>Neue Schule in Berlin | nachrichtenleicht.de</title></head>
    <body>
      <article>
        <h1>Neue Schule in Berlin</h1>
        <p>Der Link wurde in die Zwischenablage kopiert.</p>
        <p>Podcast hören</p>
        <p>In Berlin hat eine neue Schule für viele Kinder geöffnet. Die Kinder können dort zusammen lernen und spielen.</p>
        <p>Die Regierung hat das Projekt mit viel Geld unterstützt, weil gute Bildung für alle Menschen sehr wichtig ist.</p>
      </article>
    </body></html>
    """
    title, paragraphs, skip_reason = extract_clean_article(
        html,
        language="de",
        min_chars=80,
        min_paragraphs=2,
    )
    assert skip_reason is None
    assert title == "Neue Schule in Berlin"
    assert len(paragraphs) == 2
    joined = "\n".join(paragraphs)
    assert "Zwischenablage" not in joined
    assert "Podcast hören" not in joined


def test_packager_german_vocab_filter_and_content_pack_validation():
    # German Latin/umlaut words kept; pure digits/URLs/emails excluded
    assert should_exclude_from_vocab("Straße", "Straße", "noun", "A1", language="de") is False
    assert should_exclude_from_vocab("Übung", "Übung", "noun", None, language="de") is False
    assert should_exclude_from_vocab("2026", "2026", "number", None, language="de") is True
    assert (
        should_exclude_from_vocab(
            "https://example.de", "https://example.de", "foreign", None, language="de"
        )
        is True
    )
    assert (
        should_exclude_from_vocab(
            "info@ndr.de", "info@ndr.de", "foreign", None, language="de"
        )
        is True
    )

    raw = RawArticle(
        source_id="nachrichtenleicht",
        source_name="Nachrichtenleicht",
        language="de",
        script="de",
        url="https://www.nachrichtenleicht.de/test-schule-100.html",
        published_at="2026-12-31T08:00:00Z",
        title="Neue Schule in einer großen Straße",
        paragraphs=[
            "Die Regierung baut eine neue Schule an einer großen Straße.",
            "Viele Menschen finden das gut, weil die Kinder besser lernen können.",
        ],
    )
    packager = Packager(translator=None)
    pack = packager.build_pack([raw], pack_date="2026-12-31", backfill_vocab_limit=0)
    validate_content_pack(pack)

    assert len(pack["articles"]) == 1
    de_vocab_keys = [k for k in pack["vocab"] if k.startswith("de:")]
    assert len(de_vocab_keys) >= 5
    assert "de:Schule" in pack["vocab"]
    assert "de:Straße" in pack["vocab"]
    assert pack["articles"][0]["level_summary"]["dominant"] in {"A1", "A2", "B1"}


def test_vocab_enricher_accepts_de_stubs_and_relookups_offline():
    stub = _make_stub(
        "de:Schule",
        {"lemma": "Schule", "language": "de", "pos": "noun", "meanings_vi": [], "meanings_en": []},
    )
    assert stub is not None
    assert stub["language"] == "de"
    assert stub["simplified"] is None
    assert _is_enrichable_stub("de:Schule", stub) is True
    assert _is_enrichable_stub("de:2026", {"lemma": "2026", "language": "de"}) is False

    lookup = DictionaryLookup()
    gained = _offline_relookup_entry(lookup, "de:Schule", stub)
    assert gained is True
    assert stub["level"] == "A1"
    assert stub["meanings_vi"]
    assert stub["meanings_en"]


def test_book_extractor_german_detection_and_chapter_headings():
    sample = (
        "Die Regierung hat heute ein neues Gesetz für die Schulen beschlossen. "
        "Viele Eltern und Lehrer finden die Änderung gut, weil es mehr Hilfe gibt."
    )
    lang, script = detect_language_and_script(sample)
    assert (lang, script) == ("de", "de")

    assert _is_chapter_heading("Kapitel 1") is True
    assert _is_chapter_heading("Kapitel 2: Der große Tag") is True
    assert _is_chapter_heading("Teil 2") is True
    assert _is_chapter_heading("Abschnitt III") is True
    assert _is_chapter_heading("Vorwort") is True
    assert _is_chapter_heading("Das ist ein ganz normaler Satz über das Wetter.") is False

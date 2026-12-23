"""Tests for JA/ZH NLP analyzers, Furigana, Pinyin, OpenCC, JLPT, HSK 3.0, and Hán-Việt."""
from pipeline.src.dictionaries.hanviet import HanVietLookup
from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.nlp.ja_analyzer import JapaneseAnalyzer, kata_to_hira
from pipeline.src.nlp.zh_analyzer import ChineseAnalyzer


def test_kata_to_hira():
    assert kata_to_hira("ケイザイ") == "けいざい"
    assert kata_to_hira("ニホン") == "にほん"
    assert kata_to_hira("コンピュータ") == "こんぴゅーた"


def test_ja_analyzer_furigana_and_jlpt_hanviet():
    ja = JapaneseAnalyzer()
    assert ja.backend == "fugashi", f"Expected fugashi backend, got {ja.backend}"

    sents = ja.split_sentences("日本政府は経済計画を発表した。企業も投資を拡大する。")
    assert len(sents) == 2

    tokens = ja.tokenize("日本政府は経済計画を発表した。")
    surfaces = [t.surface for t in tokens]
    assert "経済" in surfaces
    assert "。" in surfaces

    econ = next(t for t in tokens if t.surface == "経済")
    assert econ.reading == "けいざい"
    assert econ.is_punct is False

    punct = next(t for t in tokens if t.surface == "。")
    assert punct.is_punct is True
    assert punct.reading == ""

    lookup = DictionaryLookup()
    entry = lookup.lookup_ja("経済", surface="経済", default_reading=econ.reading, default_pos=econ.pos)
    assert entry["reading"] == "けいざい"
    assert entry["level"] == "N3"
    assert entry["han_viet"] == "KINH TẾ"
    assert "kinh tế" in entry["meanings_vi"]


def test_zh_simplified_and_traditional_share_canonical_key():
    zh = ChineseAnalyzer()

    sents = zh.split_sentences("全球经济稳定增长。专家表示乐观。")
    assert len(sents) == 2

    hans_tokens = zh.tokenize("政府发展经济。", script="zh-Hans")
    hant_tokens = zh.tokenize("政府發展經濟。", script="zh-Hant")

    hans_econ = next(t for t in hans_tokens if "经" in t.surface)
    hant_econ = next(t for t in hant_tokens if "經" in t.surface)

    # Surface preserves original script
    assert hans_econ.surface == "经济"
    assert hant_econ.surface == "經濟"

    # Canonical simplified matches so both map to "zh:经济"
    assert hans_econ.simplified == "经济"
    assert hant_econ.simplified == "经济"
    assert hans_econ.traditional == "經濟"
    assert hant_econ.traditional == "經濟"

    # Tone-marked pinyin
    assert "jīng" in hans_econ.reading and "jì" in hans_econ.reading
    assert hans_econ.reading == hant_econ.reading

    # Punctuation check
    punct = next(t for t in hant_tokens if t.surface == "。")
    assert punct.is_punct is True
    assert punct.reading == ""

    # Dictionary lookup & HSK 3.0 + Hán-Việt
    lookup = DictionaryLookup()
    entry = lookup.lookup_zh(hant_econ.simplified, hant_econ.traditional, reading=hant_econ.reading)
    assert entry["lemma"] == "经济"
    assert entry["simplified"] == "经济"
    assert entry["traditional"] == "經濟"
    assert entry["level"] == "HSK3"
    assert entry["han_viet"] == "KINH TẾ"
    assert "kinh tế" in entry["meanings_vi"]


def test_hsk30_band_7_9_and_hanviet():
    lookup = DictionaryLookup()
    ai_entry = lookup.lookup_zh("人工智能", "人工智能", reading="rén gōng zhì néng")
    assert ai_entry["level"] == "HSK7-9"
    assert ai_entry["han_viet"] == "NHÂN CÔNG TRÍ NĂNG"

    hv = HanVietLookup()
    assert hv.lookup("環境") == "HOÀN CẢNH"
    assert hv.lookup("環境") == hv.lookup("环境")
    assert hv.lookup("開発") == "KHAI PHÁT"
    assert hv.lookup("経済") == "KINH TẾ"


def test_zh_reduplication_and_glued_classifier_hsk_fallbacks():
    lookup = DictionaryLookup()
    # Numeral + classifier / reduplication / verb complement should resolve cleanly when stem exists
    assert lookup.resolve_zh_level("一个") is not None
    assert lookup.resolve_zh_level("一年") is not None
    assert lookup.resolve_zh_level("翻翻") is not None or lookup.resolve_zh_level("看看") is not None
    assert lookup.resolve_zh_level("2026") is None
    assert lookup.resolve_zh_level("Nurhidayah") is None


def test_ja_particle_and_surface_hyphen_jlpt_fallbacks():
    lookup = DictionaryLookup()
    assert lookup.resolve_ja_level("は") == "N5"
    assert lookup.resolve_ja_level("の") == "N5"
    assert lookup.resolve_ja_level("普通-普通") == "N4"
    assert lookup.resolve_ja_level("事故") == "N4"
    assert lookup.resolve_ja_level("再開") == "N2"
    assert lookup.resolve_ja_level("2026") is None

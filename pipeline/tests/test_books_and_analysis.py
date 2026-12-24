"""Tests for offline book extractors, sentence analyzer, book packager, and manifest validation."""
from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path
from unittest.mock import patch

import docx
import pytest
from ebooklib import epub

from pipeline.pack_book import build_book_pack, write_book_pack_and_manifest
from pipeline.src.books import detect_language_and_script, extract_book
from pipeline.src.models import (
    validate_book_pack,
    validate_books_manifest,
    validate_sentence_analysis,
)
from pipeline.src.nlp.ja_analyzer import JapaneseAnalyzer
from pipeline.src.nlp.sentence_analyzer import (
    JA_GRAMMAR_PATTERNS,
    ZH_GRAMMAR_PATTERNS,
    analyze_sentence_offline,
)
from pipeline.src.nlp.zh_analyzer import ChineseAnalyzer
from pipeline.src.packager import Packager


def test_grammar_pattern_counts():
    assert len(JA_GRAMMAR_PATTERNS) >= 40
    assert len(ZH_GRAMMAR_PATTERNS) >= 40


def test_detect_language_and_script():
    ja_sample = "私は昨日、静かな喫茶店でコーヒーを飲みながら小説を読んでいました。とても不思議な時間でした。"
    assert detect_language_and_script(ja_sample) == ("ja", "ja")

    zh_hans_sample = "虽然今天的天气非常寒冷，但是他还是坚持去图书馆学习经济与发展理论，并且认真记录了重点内容。"
    assert detect_language_and_script(zh_hans_sample) == ("zh", "zh-Hans")

    zh_hant_sample = "雖然今天的天氣非常寒冷，但是他還是堅持去圖書館學習經濟與發展理論，並且認真記錄了重點內容。"
    assert detect_language_and_script(zh_hant_sample) == ("zh", "zh-Hant")


def test_extract_txt_ja_and_zh(tmp_path: Path):
    ja_txt = tmp_path / "murakami.txt"
    ja_txt.write_text(
        "第一章 静かな部屋\n"
        "- 1 -\n"
        "文鎮の中にも、ビリヤード台の上に並んだ赤と白の四個のボールの中にも死は存在していた。\n"
        "私はただ静かに窓の外の雨を眺めていた。\n\n"
        "第二章 夜の街\n"
        "12\n"
        "遠い駅の方から電車の音が聞こえてきた。夜はまだ始まったばかりだった。\n",
        encoding="utf-8",
    )
    ja_book = extract_book(ja_txt)
    assert ja_book.language == "ja"
    assert ja_book.script == "ja"
    assert len(ja_book.chapters) == 2
    assert ja_book.chapters[0].title == "第一章 静かな部屋"
    assert all(p != "- 1 -" and p != "12" for ch in ja_book.chapters for p in ch.paragraphs)

    zh_txt = tmp_path / "novel_zh.txt"
    zh_txt.write_text(
        "第一章 初冬\n"
        "虽然天气很冷，但是他还是把这本书看完了。窗外下着细雨，屋子里却很安静。\n"
        "第二章 重逢\n"
        "第二天早上，阳光透过玻璃照在桌子上，街上的人渐渐多了起来。\n",
        encoding="gb18030",
    )
    zh_book = extract_book(zh_txt)
    assert zh_book.language == "zh"
    assert zh_book.script == "zh-Hans"
    assert len(zh_book.chapters) == 2
    assert zh_book.chapters[1].title == "第二章 重逢"


def test_extract_epub_strips_ruby_and_uses_toc(tmp_path: Path):
    book = epub.EpubBook()
    book.set_identifier("test-epub-id")
    book.set_title("テスト小説")
    book.set_language("ja")
    book.add_author("山田太郎")
    book.add_metadata("DC", "description", "テスト用の短編小説です。")

    c1 = epub.EpubHtml(title="序章 はじまり", file_name="chap_01.xhtml", lang="ja")
    c1.content = (
        "<html><body><h1>序章 はじまり</h1>"
        "<p><ruby>文鎮<rt>ぶんちん</rt></ruby>の<ruby>中<rt>なか</rt></ruby>にも、静かな<ruby>時間<rt>じかん</rt></ruby>がゆっくりと流れていた。窓の外には雨が降っていた。</p>"
        "<script>alert('x')</script>"
        "<style>p{color:red}</style>"
        "</body></html>"
    )
    c2 = epub.EpubHtml(title="第一章 旅立ち", file_name="chap_02.xhtml", lang="ja")
    c2.content = (
        "<html><body><h2>第一章 旅立ち</h2>"
        "<p>朝の駅にはたくさんの人が並んでいた。私は切符を買って電車に乗った。</p>"
        "</body></html>"
    )
    tiny = epub.EpubHtml(title="表紙", file_name="note.xhtml", lang="ja")
    tiny.content = "<html><body><p>短</p></body></html>"

    book.add_item(c1)
    book.add_item(c2)
    book.add_item(tiny)
    book.toc = (epub.Link("chap_01.xhtml", "序章 はじまり", "c1"), epub.Link("chap_02.xhtml", "第一章 旅立ち", "c2"))
    book.add_item(epub.EpubNcx())
    book.add_item(epub.EpubNav())
    book.spine = ["nav", c1, c2, tiny]

    epub_path = tmp_path / "sample.epub"
    epub.write_epub(str(epub_path), book)

    extracted = extract_book(epub_path)
    assert extracted.title == "テスト小説"
    assert extracted.author == "山田太郎"
    assert extracted.language == "ja"
    assert len(extracted.chapters) == 2
    assert extracted.chapters[0].title == "序章 はじまり"
    first_para = extracted.chapters[0].paragraphs[0]
    assert "文鎮の中にも" in first_para
    assert "ぶんちん" not in first_para
    assert "alert" not in first_para
    assert "color:red" not in first_para


def test_extract_docx(tmp_path: Path):
    d = docx.Document()
    d.core_properties.title = "Docx Test Book"
    d.core_properties.author = "李明"
    d.add_heading("第一章 开始", level=1)
    d.add_paragraph("虽然天气很冷，但是他还是把这本书看完了。我们明天准备去上海出差。")
    d.add_heading("第二章 结束", level=1)
    d.add_paragraph("晚上回到家里以后，他把今天发生的事情认真写进了日记本里面。")

    docx_path = tmp_path / "sample.docx"
    d.save(str(docx_path))

    extracted = extract_book(docx_path)
    assert extracted.title == "Docx Test Book"
    assert extracted.author == "李明"
    assert extracted.language == "zh"
    assert extracted.script == "zh-Hans"
    assert len(extracted.chapters) == 2
    assert extracted.chapters[0].title == "第一章 开始"


def test_extract_mobi_mock_and_drm_error(tmp_path: Path):
    fake_mobi = tmp_path / "sample.mobi"
    fake_mobi.write_bytes(b"FAKE_MOBI_CONTENT")

    unpacked_dir = tmp_path / "unpacked_mobi_dir"
    unpacked_dir.mkdir()
    html_file = unpacked_dir / "book.html"
    html_file.write_text(
        "<html><body>"
        "<h1>第一章 始まり</h1>"
        "<p><ruby>死<rt>し</rt></ruby>は常に身近なところに存在していた。私は窓から外を見ていた。</p>"
        "<mbp:pagebreak/>"
        "<h1>第二章 続編</h1>"
        "<p>雨はやまないまま夜になり、通りの明かりが静かに光っていた。</p>"
        "</body></html>",
        encoding="utf-8",
    )
    opf_file = unpacked_dir / "content.opf"
    opf_file.write_text(
        "<package><metadata>"
        "<dc:title>模擬モビ小説</dc:title>"
        "<dc:creator>村上テスト</dc:creator>"
        "<dc:description>テスト説明</dc:description>"
        "</metadata></package>",
        encoding="utf-8",
    )

    with patch("mobi.extract", return_value=(str(unpacked_dir), str(html_file))):
        extracted = extract_book(fake_mobi)
    assert extracted.title == "模擬モビ小説"
    assert extracted.author == "村上テスト"
    assert extracted.language == "ja"
    assert len(extracted.chapters) == 2
    assert "死は常に" in extracted.chapters[0].paragraphs[0]
    assert "<rt>" not in extracted.chapters[0].paragraphs[0]
    assert not unpacked_dir.exists()  # temp dir must be cleaned up

    # DRM error detection
    with patch("mobi.extract", side_effect=RuntimeError("This ebook is DRM protected / encrypted")):
        with pytest.raises(ValueError, match="DRM"):
            extract_book(fake_mobi)


def test_sentence_analysis_murakami_ja():
    sentence = "文鎮の中にも、ビリヤード台の上に並んだ赤と白の四個のボールの中にも死は存在していた。"
    ja = JapaneseAnalyzer()
    tokens = [
        {
            "s": t.surface,
            "l": t.lemma,
            "r": t.reading,
            "p": t.is_punct,
            "lvl": None,
            "vid": None,
        }
        for t in ja.tokenize(sentence)
    ]
    analysis = analyze_sentence_offline(sentence, tokens, language="ja", translation_vi="")
    validate_sentence_analysis(analysis)

    assert analysis["source"] == "offline"
    assert "ぶんちん" in analysis["reading_full"]
    assert "そんざい" in analysis["reading_full"]
    assert len(analysis["clauses"]) >= 3
    roles = [c["role"] for c in analysis["clauses"]]
    assert any("Trạng ngữ vị trí" in r for r in roles)
    assert any("Vị ngữ chính" in r for r in roles)

    patterns = [gp["pattern"] for gp in analysis["grammar_points"]]
    assert "Aにも、Bにも〜" in patterns
    assert "〜ている / 〜ていた" in patterns


def test_sentence_analysis_zh():
    sentence = "虽然天气很冷，但是他还是把这本书看完了。"
    zh = ChineseAnalyzer()
    tokens = [
        {
            "s": t.surface,
            "l": t.simplified,
            "r": t.reading,
            "p": t.is_punct,
            "lvl": None,
            "vid": None,
        }
        for t in zh.tokenize(sentence, script="zh-Hans")
    ]
    analysis = analyze_sentence_offline(
        sentence, tokens, language="zh", translation_vi="", script="zh-Hans"
    )
    validate_sentence_analysis(analysis)

    assert analysis["source"] == "offline"
    assert "suī rán" in analysis["reading_full"]
    assert " ，" not in analysis["reading_full"]
    assert " 。" not in analysis["reading_full"]
    assert len(analysis["clauses"]) >= 2

    patterns = [gp["pattern"] for gp in analysis["grammar_points"]]
    assert "虽然…但是…" in patterns
    assert any("把" in p for p in patterns)


def test_pack_book_end_to_end_and_manifest(tmp_path: Path):
    txt_path = tmp_path / "mini_novel.txt"
    txt_path.write_text(
        "第一章 朝の光\n"
        "2026年、Nurhidayahは東京で経済の計画について発表した。文鎮の中にも、ビリヤード台の上に並んだ赤と白の四個のボールの中にも死は存在していた。\n"
        "第二章 静かな夜\n"
        "私は学校で新しい技術の研究を続けている。日本社会の変化はこれからも続くだろう。\n",
        encoding="utf-8",
    )
    extracted = extract_book(txt_path, title_override="ミニ小説", author_override="作者テスト")
    packager = Packager(translator=None)
    pack = build_book_pack(extracted, packager=packager, translator=None, analyze=True)
    validate_book_pack(pack)

    out_dir = tmp_path / "books_out"
    pack_path, manifest_path = write_book_pack_and_manifest(pack, out_dir=out_dir)
    assert pack_path.name.endswith(".book.json.gz")
    assert manifest_path.exists()

    # Check gzip round-trip and manifest sha256
    gz_bytes = pack_path.read_bytes()
    decoded = json.loads(gzip.decompress(gz_bytes).decode("utf-8"))
    validate_book_pack(decoded)
    assert decoded["book"]["chapter_count"] == 2
    assert decoded["chapters"][0]["paragraphs"][0]["sentences"][0]["analysis"]["source"] == "offline"

    # Vocab filter check: digits, pure Latin, and unleveled proper nouns excluded
    vocab = decoded["vocab"]
    assert "ja:2026" not in vocab
    assert "ja:Nurhidayah" not in vocab
    assert "ja:経済" in vocab

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_books_manifest(manifest)
    assert len(manifest["books"]) == 1
    assert manifest["books"][0]["sha256"] == hashlib.sha256(gz_bytes).hexdigest()
    assert manifest["books"][0]["size_bytes"] == len(gz_bytes)
    assert manifest["books"][0]["url"] == pack_path.name

    # Verify manifest preserves existing books when packing a second book
    txt2 = tmp_path / "second_zh.txt"
    txt2.write_text(
        "第一章 开始\n"
        "虽然天气很冷，但是他还是把这本书看完了。经济的发展对社会非常重要。\n",
        encoding="utf-8",
    )
    ext2 = extract_book(txt2, title_override="中文测试书", author_override="王五")
    pack2 = build_book_pack(ext2, packager=packager, translator=None, analyze=True)
    write_book_pack_and_manifest(pack2, out_dir=out_dir)
    manifest2 = json.loads(manifest_path.read_text(encoding="utf-8"))
    validate_books_manifest(manifest2)
    assert len(manifest2["books"]) == 2


def test_vertical_punct_kanji_resplit_and_front_matter():
    from pipeline.src.books.extractor import (
        ExtractedChapter,
        _clean_text,
        _is_noise_line,
        _maybe_resplit_kanji_chapters,
        _promote_short_opening_title,
    )

    assert _clean_text("﹁ピ︱ス﹂と緑は言った。") == "「ピース」と緑は言った。"
    assert _clean_text("バスケットボ︱ル") == "バスケットボール"
    assert _clean_text("ニュ︱ス") == "ニュース"
    assert _is_noise_line("【以下作品由东瀛志制作】")
    assert _is_noise_line("以下作品由东瀛志制作")

    generic = [
        ExtractedChapter(
            index=1,
            title="Chương 1",
            paragraphs=[
                "一",
                "静かな森の中で、僕は長い間昔の記憶を静かに思い返していた。とても不思議な朝だった。",
                "二",
                "高校を卒業するまでの十ヵ月間、僕はまわりの世界の中に自分の位置を探していた。",
            ],
        ),
        ExtractedChapter(
            index=2,
            title="Chương 2",
            paragraphs=[
                "三",
                "彼女は椅子に座ってサングラスの奥から僕をじっと眺め、ゆっくりと微笑みかけた。",
                "あとがき",
                "この小説は一九八七年に書き上げられたものです。最後まで読んでくれてありがとう。",
            ],
        ),
    ]
    resplit = _maybe_resplit_kanji_chapters(generic)
    assert [c.title for c in resplit] == ["第1章（一）", "第2章（二）", "第3章（三）", "あとがき"]

    front = [
        ExtractedChapter(
            index=1,
            title="Chương 1",
            paragraphs=["作者简介", "林语堂，福建龙溪人，1895年出生于福建一个基督教家庭。"],
        ),
        ExtractedChapter(
            index=2,
            title="Chương 2",
            paragraphs=["作者序", "“小说”者，小故事也。无事可做时，不妨坐下听听。"],
        ),
    ]
    promoted = _promote_short_opening_title(front)
    assert [c.title for c in promoted] == ["作者简介", "作者序"]
    assert promoted[0].paragraphs == ["林语堂，福建龙溪人，1895年出生于福建一个基督教家庭。"]

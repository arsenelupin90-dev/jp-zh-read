"""Offline book extractor supporting .mobi, .azw3, .azw, .prc, .epub, .txt, and .docx."""
from __future__ import annotations

import logging
import re
import shutil
import warnings
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from urllib.parse import unquote

from bs4 import BeautifulSoup, Tag, XMLParsedAsHTMLWarning

warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)

logger = logging.getLogger(__name__)

_KANA_RE = re.compile(r"[\u3040-\u309F\u30A0-\u30FF]")
_CJK_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")
_CJK_KANA_RE = re.compile(r"[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")
_ZERO_WIDTH_RE = re.compile(r"[\u200B\u200C\u200D\u2060\uFEFF\u00AD]")
_MULTI_SPACE_RE = re.compile(r"[ \t\f\v]+")
_PAGE_NUMBER_RE = re.compile(
    r"^\s*(?:[-–—−\[\(（]*\s*(?:[Pp]\.?\s*)?\d{1,5}(?:\s*/\s*\d{1,5})?\s*[-–—−\]\)）]*|[Pp]age\s+\d{1,5})\s*$"
)
_DECORATIVE_LINE_RE = re.compile(r"^[\s\-_=*~•·◆◇■□●○★☆※─━═┄┅┈┉]+$")

_CHAPTER_TITLE_RE = re.compile(
    r"^(?:"
    r"第[一二三四五六七八九十百千万〇零0-9０-９]+[章回話節部巻編卷话节](?:[\s　:：—\-–・、].{0,45})?"
    r"|(?:プロローグ|エピローグ|序章|終章|あとがき|前書き|まえがき|序言|楔子|尾声|尾聲|番外(?:編|篇)?|後記|后记|前言|引子)(?:[\s　:：—\-–・].{0,40})?"
    r"|(?:CHAPTER|Chapter|Kapitel|KAPITEL|Teil|TEIL|Abschnitt|ABSCHNITT)\s+[0-9IVXLCDM]+(?:[\s:：—\-–.].{0,45})?"
    r"|(?:Prolog|PROLOG|Epilog|EPILOG|Vorwort|VORWORT|Nachwort|NACHWORT)(?:[\s:：—\-–.].{0,45})?"
    r")$"
)

_BOILERPLATE_PHRASES = (
    "all rights reserved",
    "copyright ©",
    "© ",
    "無断転載",
    "禁じます",
    "版权所有",
    "版權所有",
    "電子書籍",
    "kindle版",
    "底本：",
)

_HEADING_STYLE_PREFIXES = (
    "heading 1",
    "heading 2",
    "title",
    "見出し 1",
    "見出し 2",
    "見出し1",
    "見出し2",
    "标题 1",
    "标题 2",
    "标题1",
    "标题2",
    "überschrift 1",
    "überschrift 2",
)

_DRM_KEYWORDS = ("drm", "encrypt", "encrypted", "protection", "protected", "adept", "kfx")
_STRIP_TAGS = ("rt", "rp", "style", "script", "img", "svg", "noscript", "head", "nav")
_TXT_FALLBACK_CHUNK_SIZE = 45
_MIN_CHAPTER_CJK_KANA = 20

_SUPPORTED_MOBI_EXTS = {".mobi", ".azw3", ".azw", ".prc"}
_SUPPORTED_EXTS = _SUPPORTED_MOBI_EXTS | {".epub", ".txt", ".docx"}


@dataclass
class ExtractedChapter:
    index: int
    title: str
    paragraphs: List[str] = field(default_factory=list)


@dataclass
class ExtractedBook:
    title: str
    author: str
    language: str  # "ja" | "zh" | "de"
    script: str    # "ja" | "zh-Hans" | "zh-Hant" | "de"
    description: str
    chapters: List[ExtractedChapter] = field(default_factory=list)


def _count_cjk_kana(text: str) -> int:
    return len(_CJK_KANA_RE.findall(text or ""))


_VERTICAL_PUNCT_MAP = str.maketrans({
    "﹁": "「",
    "﹂": "」",
    "﹃": "『",
    "﹄": "』",
    "︻": "【",
    "︼": "】",
    "︵": "（",
    "︶": "）",
    "︷": "｛",
    "︸": "｝",
    "︹": "〔",
    "︺": "〕",
    "︽": "《",
    "︾": "》",
    "︿": "〈",
    "﹀": "〉",
    "︗": "〖",
    "︘": "〗",
})
_KATAKANA_DASH_RE_LEFT = re.compile(r"(?<=[\u30A0-\u30FF])︱")
_KATAKANA_DASH_RE_RIGHT = re.compile(r"︱(?=[\u30A0-\u30FF])")
_FAN_RIP_RE = re.compile(r"^[\s【︻\[（(]*以下作品由.{0,40}制作[\s】︼\]）)]*$")
_GENERIC_CHAPTER_TITLE_RE = re.compile(r"^Chương\s+\d+$")
_STANDALONE_SPECIAL_TITLE_RE = re.compile(
    r"^(?:プロローグ|エピローグ|序章|終章|あとがき|まえがき|前書き|序言|楔子|尾声|尾聲|後記|后记|前言|引子|作者简介|作者簡介|作者序)$"
)
_FRONT_BACK_TITLES = frozenset({
    "作者简介",
    "作者簡介",
    "作者序",
    "序言",
    "前言",
    "引子",
    "楔子",
    "后记",
    "後記",
    "あとがき",
    "まえがき",
    "前書き",
    "プロローグ",
    "エピローグ",
})
_KANJI_CHAPTER_MAP: Dict[str, int] = {
    "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
    "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15, "十六": 16, "十七": 17, "十八": 18, "十九": 19, "二十": 20,
    "二十一": 21, "二十二": 22, "二十三": 23, "二十四": 24, "二十五": 25, "二十六": 26, "二十七": 27, "二十八": 28, "二十九": 29, "三十": 30,
}


def _normalize_vertical_punctuation(text: str) -> str:
    if not text:
        return ""
    if "︱" in text:
        text = _KATAKANA_DASH_RE_LEFT.sub("ー", text)
        text = _KATAKANA_DASH_RE_RIGHT.sub("ー", text)
        text = text.replace("︱", "—")
    return text.translate(_VERTICAL_PUNCT_MAP)


def _clean_text(text: str) -> str:
    if not text:
        return ""
    text = _ZERO_WIDTH_RE.sub("", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")
    text = _normalize_vertical_punctuation(text)
    # Keep normal text clean while trimming full-width/ASCII edge whitespace
    text = _MULTI_SPACE_RE.sub(" ", text)
    return text.strip(" \t\u3000")


def _is_noise_line(line: str) -> bool:
    if not line:
        return True
    if _PAGE_NUMBER_RE.match(line):
        return True
    if _DECORATIVE_LINE_RE.match(line):
        return True
    if _FAN_RIP_RE.match(line):
        return True
    if len(line) <= 60 and "以下作品由" in line and "制作" in line:
        return True
    return False


def _maybe_resplit_kanji_chapters(chapters: List[ExtractedChapter]) -> List[ExtractedChapter]:
    """Re-split generic 'Chương N' chapters if text contains a sequential Kanji-numeral series (一, 二, 三...)."""
    if not chapters or not all(_GENERIC_CHAPTER_TITLE_RE.match(ch.title) for ch in chapters):
        return chapters

    merged: List[str] = [p for ch in chapters for p in ch.paragraphs]
    if not merged:
        return chapters

    # Collect strictly ascending sequential Kanji numerals starting from 1 (一)
    expected = 1
    marker_indices: List[Tuple[int, str]] = []
    for idx, para in enumerate(merged):
        cleaned = para.strip()
        if cleaned in _KANJI_CHAPTER_MAP and _KANJI_CHAPTER_MAP[cleaned] == expected:
            marker_indices.append((idx, f"第{expected}章（{cleaned}）"))
            expected += 1
        elif _STANDALONE_SPECIAL_TITLE_RE.match(cleaned) and (expected > 1 or idx <= 5):
            marker_indices.append((idx, cleaned))

    num_kanji_chapters = expected - 1
    if num_kanji_chapters < 3 or not marker_indices:
        return chapters

    new_chapters: List[ExtractedChapter] = []
    first_idx = marker_indices[0][0]
    if first_idx > 0:
        preamble = merged[:first_idx]
        if _count_cjk_kana("".join(preamble)) >= _MIN_CHAPTER_CJK_KANA:
            new_chapters.append(ExtractedChapter(index=1, title="序", paragraphs=preamble))

    for pos, (start_idx, title) in enumerate(marker_indices):
        end_idx = marker_indices[pos + 1][0] if pos + 1 < len(marker_indices) else len(merged)
        body = merged[start_idx + 1 : end_idx]
        if not body:
            continue
        new_chapters.append(
            ExtractedChapter(index=len(new_chapters) + 1, title=title, paragraphs=body)
        )

    return _filter_short_chapters(new_chapters) if new_chapters else chapters


_TOC_CHAPTER_HEADERS = frozenset({
    "table of contents",
    "contents",
    "目次",
    "目录",
    "目錄",
})


def _promote_short_opening_title(chapters: List[ExtractedChapter]) -> List[ExtractedChapter]:
    """Promote known front/back-matter headings from paragraph 0 and drop embedded TOC pages."""
    kept: List[ExtractedChapter] = []
    for ch in chapters:
        if _GENERIC_CHAPTER_TITLE_RE.match(ch.title) and ch.paragraphs:
            first = ch.paragraphs[0].strip()
            if first.lower() in _TOC_CHAPTER_HEADERS:
                continue
            if len(ch.paragraphs) >= 2 and (
                first in _FRONT_BACK_TITLES
                or (len(first) <= 24 and first.startswith(("关于《", "关於《", "關於《")))
            ):
                ch.title = first
                ch.paragraphs = ch.paragraphs[1:]
        kept.append(ch)
    for i, ch in enumerate(kept, start=1):
        ch.index = i
    return kept


def _is_boilerplate_paragraph(text: str) -> bool:
    low = text.lower()
    if len(text) <= 120 and any(phrase in low for phrase in _BOILERPLATE_PHRASES):
        return True
    return False


def _is_chapter_heading(line: str) -> bool:
    cleaned = _clean_text(line)
    if not cleaned or len(cleaned) > 60:
        return False
    return bool(_CHAPTER_TITLE_RE.match(cleaned))


def _is_drm_error(msg: str) -> bool:
    low = (msg or "").lower()
    return any(kw in low for kw in _DRM_KEYWORDS)


_DE_STOPWORDS = frozenset({
    "der", "die", "das", "und", "ist", "ein", "eine", "nicht", "ich", "sie",
    "es", "von", "zu", "mit", "auf", "für", "auch", "sich", "dem", "den",
    "des", "aber", "wie", "über", "nach", "bei", "aus", "sind", "war", "hat",
    "haben", "werden", "wird", "kann", "oder", "dass", "weil", "wenn", "zur",
    "zum", "einem", "einen", "einer", "noch", "nur", "sehr",
})
_DE_UMLAUT_RE = re.compile(r"[äöüßÄÖÜ]")
_DE_WORD_RE = re.compile(r"[A-Za-zÄÖÜäöüß]+")


def _looks_german(sample: str) -> bool:
    words = _DE_WORD_RE.findall(sample or "")
    if not words:
        return False
    stop_hits = sum(1 for w in words if w.lower() in _DE_STOPWORDS)
    umlaut_hits = len(_DE_UMLAUT_RE.findall(sample or ""))
    return stop_hits >= 3 or (umlaut_hits >= 2 and stop_hits >= 1)


def detect_language_and_script(sample_text: str) -> Tuple[str, str]:
    """Detect ('ja', 'ja'), ('zh', 'zh-Hans'), ('zh', 'zh-Hant'), or ('de', 'de') from sample text."""
    sample = (sample_text or "")[:12000]
    kana_count = len(_KANA_RE.findall(sample))
    cjk_count = len(_CJK_RE.findall(sample))
    total = kana_count + cjk_count

    if total > 0 and (kana_count / total) >= 0.05:
        return ("ja", "ja")

    if cjk_count == 0:
        if kana_count > 0:
            return ("ja", "ja")
        if _looks_german(sample):
            return ("de", "de")
        return ("zh", "zh-Hans")

    try:
        from opencc import OpenCC  # type: ignore

        cc_t2s = OpenCC("t2s")
        cc_s2t = OpenCC("s2t")
        s_t2s = cc_t2s.convert(sample)
        s_s2t = cc_s2t.convert(sample)
        t2s_diffs = sum(1 for a, b in zip(sample, s_t2s) if a != b)
        s2t_diffs = sum(1 for a, b in zip(sample, s_s2t) if a != b)
        if t2s_diffs > s2t_diffs:
            return ("zh", "zh-Hant")
        return ("zh", "zh-Hans")
    except Exception as exc:
        logger.warning("opencc unavailable for script detection (%s); defaulting to zh-Hans", exc)
        return ("zh", "zh-Hans")


def _make_soup(html_content: str) -> BeautifulSoup:
    try:
        return BeautifulSoup(html_content, "lxml")
    except Exception:
        return BeautifulSoup(html_content, "html.parser")


def _strip_unwanted_tags(root: Tag | BeautifulSoup) -> None:
    for tag in list(root.find_all(_STRIP_TAGS)):
        tag.decompose()
    # Also remove hidden elements or elements explicitly marked as epub:type toc/cover/pagebreak
    for tag in list(root.find_all(attrs={"aria-hidden": "true"})):
        tag.decompose()


def _extract_paragraphs_from_container(container: Tag | BeautifulSoup) -> List[str]:
    """Extract clean paragraphs from an HTML body/section while preserving ruby base text."""
    _strip_unwanted_tags(container)
    blocks: List[str] = []

    target_tags = container.find_all(["h1", "h2", "h3", "p", "li", "blockquote", "div"])
    if not target_tags:
        raw_text = container.get_text("\n")
        for line in raw_text.splitlines():
            cleaned = _clean_text(line)
            if not _is_noise_line(cleaned) and not _is_boilerplate_paragraph(cleaned):
                blocks.append(cleaned)
        return blocks

    for elem in target_tags:
        # Avoid duplicating text from wrapper <div> containing nested block tags
        if elem.name == "div" and elem.find(["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote"]):
            continue
        if elem.name == "p" and elem.find_parent("blockquote"):
            continue
        # Convert <br> inside a block to newlines so multi-line blocks split cleanly
        for br in elem.find_all("br"):
            br.replace_with("\n")
        text = elem.get_text("")
        for line in text.splitlines():
            cleaned = _clean_text(line)
            if _is_noise_line(cleaned):
                continue
            if _is_boilerplate_paragraph(cleaned):
                continue
            blocks.append(cleaned)

    return blocks


def _chunk_paragraphs(paragraphs: List[str], chunk_size: int = _TXT_FALLBACK_CHUNK_SIZE) -> List[ExtractedChapter]:
    chapters: List[ExtractedChapter] = []
    for start in range(0, len(paragraphs), chunk_size):
        chunk = paragraphs[start : start + chunk_size]
        if not chunk:
            continue
        idx = len(chapters) + 1
        chapters.append(ExtractedChapter(index=idx, title=f"第{idx}部分", paragraphs=chunk))
    return chapters


def _split_paragraphs_into_chapters(paragraphs: List[str]) -> List[ExtractedChapter]:
    """Split a flat paragraph list by chapter regexes, falling back to fixed-size chunks."""
    if not paragraphs:
        return []

    chapters: List[ExtractedChapter] = []
    current_title: Optional[str] = None
    current_paras: List[str] = []
    found_marker = False

    def _flush() -> None:
        nonlocal current_title, current_paras
        if not current_paras:
            current_title = None
            return
        idx = len(chapters) + 1
        title = current_title or f"序 / Phần {idx}"
        chapters.append(ExtractedChapter(index=idx, title=title, paragraphs=current_paras))
        current_title = None
        current_paras = []

    for para in paragraphs:
        if _is_chapter_heading(para):
            found_marker = True
            _flush()
            current_title = para
        else:
            current_paras.append(para)

    _flush()

    if not found_marker:
        return _chunk_paragraphs(paragraphs, chunk_size=_TXT_FALLBACK_CHUNK_SIZE)

    # Re-index cleanly
    for i, ch in enumerate(chapters, start=1):
        ch.index = i
    return chapters


def _filter_short_chapters(chapters: List[ExtractedChapter]) -> List[ExtractedChapter]:
    if not chapters:
        return []
    kept = [
        ch for ch in chapters
        if _count_cjk_kana("".join(ch.paragraphs)) >= _MIN_CHAPTER_CJK_KANA
        or len("".join(ch.paragraphs).strip()) >= 40
    ]
    if not kept:
        # Keep non-empty chapters if entire file is a very short sample/poem
        kept = [ch for ch in chapters if any(p.strip() for p in ch.paragraphs)]
    for i, ch in enumerate(kept, start=1):
        ch.index = i
    return kept


def _decode_txt_bytes(data: bytes) -> str:
    """Decode text file bytes using safe BOM-aware CJK charset cascade."""
    # Check UTF-16 BOM explicitly so we never mis-decode ASCII/Shift-JIS as UTF-16
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace")
    if data.startswith(b"\xef\xbb\xbf"):
        return data.decode("utf-8-sig", errors="replace")

    # Try strict encodings in priority order
    candidates = ("utf-8", "cp932", "shift_jis", "gb18030", "big5")
    for enc in candidates:
        try:
            decoded = data.decode(enc)
            if enc != "utf-8":
                # Quick sanity check: prefer encoding that yields readable CJK/kana
                if _count_cjk_kana(decoded[:4000]) == 0 and len(decoded) > 50:
                    continue
            return decoded
        except UnicodeDecodeError:
            continue

    # Last resort: UTF-8 with replacement characters
    return data.decode("utf-8", errors="replace")


def _extract_txt(file_path: Path) -> Tuple[str, str, str, List[ExtractedChapter]]:
    data = file_path.read_bytes()
    raw_text = _decode_txt_bytes(data)
    raw_text = _ZERO_WIDTH_RE.sub("", raw_text).replace("\r\n", "\n").replace("\r", "\n")

    paragraphs: List[str] = []
    for line in raw_text.splitlines():
        cleaned = _clean_text(line)
        if _is_noise_line(cleaned) or _is_boilerplate_paragraph(cleaned):
            continue
        paragraphs.append(cleaned)

    chapters = _split_paragraphs_into_chapters(paragraphs)
    chapters = _filter_short_chapters(chapters)
    return file_path.stem, "", "", chapters


def _extract_docx(file_path: Path) -> Tuple[str, str, str, List[ExtractedChapter]]:
    try:
        import docx  # type: ignore
    except ImportError as exc:
        raise ImportError(
            "Thiếu thư viện python-docx để đọc file .docx. Hãy chạy: pip install python-docx>=1.1.0"
        ) from exc

    doc = docx.Document(str(file_path))
    props = doc.core_properties
    title = _clean_text(getattr(props, "title", "") or "") or file_path.stem
    author = _clean_text(getattr(props, "author", "") or "")
    description = _clean_text(getattr(props, "comments", "") or "")

    chapters: List[ExtractedChapter] = []
    current_title: Optional[str] = None
    current_paras: List[str] = []
    saw_heading = False

    def _flush() -> None:
        nonlocal current_title, current_paras
        if not current_paras:
            current_title = None
            return
        idx = len(chapters) + 1
        chapters.append(
            ExtractedChapter(
                index=idx,
                title=current_title or f"Chương {idx}",
                paragraphs=current_paras,
            )
        )
        current_title = None
        current_paras = []

    for para in doc.paragraphs:
        text = _clean_text(para.text or "")
        if _is_noise_line(text) or _is_boilerplate_paragraph(text):
            continue
        style_name = (para.style.name if para.style is not None else "") or ""
        style_low = style_name.strip().lower()
        is_heading_style = any(style_low.startswith(pref) for pref in _HEADING_STYLE_PREFIXES)
        if is_heading_style or _is_chapter_heading(text):
            saw_heading = True
            _flush()
            current_title = text
        else:
            current_paras.append(text)

    _flush()

    if not saw_heading:
        all_paras = [p for ch in chapters for p in ch.paragraphs]
        chapters = _chunk_paragraphs(all_paras, chunk_size=_TXT_FALLBACK_CHUNK_SIZE)

    chapters = _filter_short_chapters(chapters)
    return title, author, description, chapters


def _collect_toc_titles(toc_items: object, mapping: Dict[str, str]) -> None:
    if not toc_items:
        return
    if isinstance(toc_items, (list, tuple)):
        for item in toc_items:
            if isinstance(item, (list, tuple)):
                if len(item) >= 1:
                    _collect_toc_titles(item[0], mapping)
                if len(item) >= 2:
                    _collect_toc_titles(item[1], mapping)
            else:
                _collect_toc_titles(item, mapping)
        return

    href = getattr(toc_items, "href", None)
    label = getattr(toc_items, "title", None)
    if href and label:
        base = unquote(str(href).split("#", 1)[0]).replace("\\", "/").lstrip("./")
        cleaned_label = _clean_text(str(label))
        if base and cleaned_label and base not in mapping:
            mapping[base] = cleaned_label
            # Also store basename for relative spine matching
            basename = Path(base).name
            if basename and basename not in mapping:
                mapping[basename] = cleaned_label


def _check_epub_drm(file_path: Path) -> None:
    try:
        with zipfile.ZipFile(file_path, "r") as zf:
            names = {n.lower(): n for n in zf.namelist()}
            enc_name = names.get("meta-inf/encryption.xml")
            if enc_name:
                xml_text = zf.read(enc_name).decode("utf-8", errors="ignore").lower()
                if "encrypteddata" in xml_text and "font" not in xml_text:
                    raise ValueError(
                        "File EPUB này có DRM / mã hóa (META-INF/encryption.xml). "
                        "This EPUB appears to be DRM-protected and cannot be extracted."
                    )
                if "encrypteddata" in xml_text and (
                    "application/xhtml" in xml_text or "text/html" in xml_text or "adept" in xml_text
                ):
                    raise ValueError(
                        "File EPUB này có DRM / mã hóa nội dung. "
                        "This EPUB appears to be DRM-protected and cannot be extracted."
                    )
    except ValueError:
        raise
    except Exception:
        # Let ebooklib surface structural ZIP errors below
        pass


def _extract_epub(file_path: Path) -> Tuple[str, str, str, List[ExtractedChapter]]:
    try:
        import ebooklib  # type: ignore
        from ebooklib import epub  # type: ignore
    except ImportError as exc:
        raise ImportError(
            "Thiếu thư viện ebooklib để đọc file .epub. Hãy chạy: pip install ebooklib>=0.18"
        ) from exc

    _check_epub_drm(file_path)

    book = None
    last_exc: Optional[Exception] = None
    for opts in ({"ignore_ncx": False}, {"ignore_ncx": True}, None):
        try:
            if opts is None:
                book = epub.read_epub(str(file_path))
            else:
                book = epub.read_epub(str(file_path), options=opts)
            break
        except Exception as exc:
            last_exc = exc
            if _is_drm_error(str(exc)):
                raise ValueError(
                    f"File EPUB bị khóa DRM hoặc mã hóa: {exc} "
                    "(DRM-protected EPUB cannot be extracted)."
                ) from exc

    if book is None:
        raise ValueError(f"Không thể đọc file EPUB '{file_path.name}': {last_exc}")

    def _get_dc_first(name: str) -> str:
        vals = book.get_metadata("DC", name) or []
        for entry in vals:
            if entry and entry[0]:
                cleaned = _clean_text(str(entry[0]))
                if cleaned:
                    return cleaned
        return ""

    title = _get_dc_first("title") or file_path.stem
    author = _get_dc_first("creator")
    description = _get_dc_first("description")

    toc_map: Dict[str, str] = {}
    _collect_toc_titles(getattr(book, "toc", []), toc_map)

    items_by_id = {item.get_id(): item for item in book.get_items()}
    doc_items = []
    seen_ids = set()

    for spine_entry in getattr(book, "spine", []) or []:
        item_id = spine_entry[0] if isinstance(spine_entry, (tuple, list)) else spine_entry
        if item_id in seen_ids:
            continue
        item = items_by_id.get(item_id)
        if item is not None and item.get_type() == ebooklib.ITEM_DOCUMENT:
            doc_items.append(item)
            seen_ids.add(item_id)

    if not doc_items:
        doc_items = [item for item in book.get_items() if item.get_type() == ebooklib.ITEM_DOCUMENT]

    chapters: List[ExtractedChapter] = []
    for item in doc_items:
        item_name = unquote(str(item.get_name() or "")).replace("\\", "/").lstrip("./")
        low_name = item_name.lower()
        if any(skip in low_name for skip in ("cover", "toc", "nav.", "colophon", "titlepage", "copyright")):
            # Still parse if it's large enough? Skip explicit nav/toc/cover files
            if low_name.endswith(("nav.xhtml", "toc.xhtml", "toc.html", "cover.xhtml", "cover.html")):
                continue

        raw_bytes = item.get_content() or b""
        html_text = raw_bytes.decode("utf-8", errors="replace")
        soup = _make_soup(html_text)
        body = soup.body if soup.body is not None else soup

        heading_tag = body.find(["h1", "h2", "h3"])
        heading_title = _clean_text(heading_tag.get_text("")) if heading_tag else ""
        # Clear ruby annotations inside heading_title if present
        if heading_tag:
            heading_copy = _make_soup(str(heading_tag))
            _strip_unwanted_tags(heading_copy)
            heading_title = _clean_text(heading_copy.get_text(""))

        paragraphs = _extract_paragraphs_from_container(body)
        if not paragraphs:
            continue

        ch_title = (
            toc_map.get(item_name)
            or toc_map.get(Path(item_name).name)
            or heading_title
            or f"Chương {len(chapters) + 1}"
        )
        # Avoid repeating the chapter title verbatim as paragraph 0
        if paragraphs and _clean_text(paragraphs[0]) == ch_title and len(paragraphs) > 1:
            paragraphs = paragraphs[1:]

        if not paragraphs:
            continue
        chapters.append(
            ExtractedChapter(
                index=len(chapters) + 1,
                title=ch_title,
                paragraphs=paragraphs,
            )
        )

    chapters = _filter_short_chapters(chapters)
    return title, author, description, chapters


def _parse_opf_metadata(temp_dir: Path) -> Tuple[str, str, str]:
    """Read dc:title, dc:creator, dc:description from any OPF file inside extracted MOBI dir."""
    opf_files = sorted(temp_dir.rglob("*.opf"))
    if not opf_files:
        return "", "", ""
    try:
        xml_text = opf_files[0].read_text(encoding="utf-8", errors="replace")
        soup = _make_soup(xml_text)

        def _find_dc(local_name: str) -> str:
            for tag_name in (f"dc:{local_name}", local_name):
                tag = soup.find(tag_name)
                if tag is not None:
                    val = _clean_text(tag.get_text(" "))
                    if val:
                        return val
            return ""

        return _find_dc("title"), _find_dc("creator"), _find_dc("description")
    except Exception as exc:
        logger.debug("Could not parse OPF metadata: %s", exc)
        return "", "", ""


def _extract_html_to_chapters(html_text: str) -> List[ExtractedChapter]:
    """Extract chapters from a MOBI/AZW3 single HTML/XHTML file."""
    # Split on <mbp:pagebreak .../> first if present
    pagebreak_re = re.compile(r"<mbp:pagebreak\b[^>]*?/?>", re.IGNORECASE)
    sections = pagebreak_re.split(html_text)
    chapters: List[ExtractedChapter] = []

    if len(sections) > 1:
        for sec in sections:
            soup = _make_soup(sec)
            body = soup.body if soup.body is not None else soup
            heading_tag = body.find(["h1", "h2", "h3"])
            heading_title = ""
            if heading_tag is not None:
                h_copy = _make_soup(str(heading_tag))
                _strip_unwanted_tags(h_copy)
                heading_title = _clean_text(h_copy.get_text(""))
            paragraphs = _extract_paragraphs_from_container(body)
            if not paragraphs:
                continue
            ch_title = heading_title or (
                paragraphs[0] if _is_chapter_heading(paragraphs[0]) else f"Chương {len(chapters) + 1}"
            )
            if paragraphs and paragraphs[0] == ch_title and len(paragraphs) > 1:
                paragraphs = paragraphs[1:]
            if not paragraphs:
                continue
            chapters.append(ExtractedChapter(index=len(chapters) + 1, title=ch_title, paragraphs=paragraphs))
        filtered = _filter_short_chapters(chapters)
        if filtered:
            return filtered

    # Fallback: parse full HTML and split by h1/h2/h3 or chapter regexes
    soup = _make_soup(html_text)
    body = soup.body if soup.body is not None else soup
    _strip_unwanted_tags(body)

    current_title: Optional[str] = None
    current_paras: List[str] = []
    saw_heading = False

    def _flush() -> None:
        nonlocal current_title, current_paras
        if not current_paras:
            current_title = None
            return
        idx = len(chapters) + 1
        chapters.append(
            ExtractedChapter(
                index=idx,
                title=current_title or f"Chương {idx}",
                paragraphs=current_paras,
            )
        )
        current_title = None
        current_paras = []

    for elem in body.find_all(["h1", "h2", "h3", "p", "li", "blockquote", "div"]):
        if elem.name == "div" and elem.find(["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote"]):
            continue
        if elem.name == "p" and elem.find_parent("blockquote"):
            continue
        for br in elem.find_all("br"):
            br.replace_with("\n")
        raw = elem.get_text("")
        lines = [_clean_text(ln) for ln in raw.splitlines()]
        lines = [ln for ln in lines if not _is_noise_line(ln) and not _is_boilerplate_paragraph(ln)]
        if not lines:
            continue
        if elem.name in ("h1", "h2", "h3"):
            saw_heading = True
            _flush()
            current_title = " ".join(lines)
            continue
        for ln in lines:
            if _is_chapter_heading(ln):
                saw_heading = True
                _flush()
                current_title = ln
            else:
                current_paras.append(ln)

    _flush()
    if not saw_heading:
        all_paras = [p for ch in chapters for p in ch.paragraphs]
        chapters = _chunk_paragraphs(all_paras, chunk_size=_TXT_FALLBACK_CHUNK_SIZE)
    return _filter_short_chapters(chapters)


def _extract_mobi(file_path: Path) -> Tuple[str, str, str, List[ExtractedChapter]]:
    try:
        import mobi  # type: ignore
    except ImportError as exc:
        raise ImportError(
            "Thiếu thư viện mobi để đọc file .mobi/.azw3. Hãy chạy: pip install mobi>=0.3.3"
        ) from exc

    tempdir: Optional[str] = None
    try:
        try:
            tempdir, extracted_path_str = mobi.extract(str(file_path))
        except Exception as exc:
            msg = str(exc)
            if _is_drm_error(msg):
                raise ValueError(
                    f"File '{file_path.name}' bị bảo vệ DRM / mã hóa, không thể trích xuất offline. "
                    f"(DRM-protected ebook: {msg})"
                ) from exc
            raise ValueError(f"Không thể giải nén file MOBI/AZW3 '{file_path.name}': {msg}") from exc

        extracted_path = Path(extracted_path_str)
        ext = extracted_path.suffix.lower()

        if ext == ".epub":
            return _extract_epub(extracted_path)

        if ext in (".html", ".xhtml", ".htm"):
            opf_title, opf_author, opf_desc = _parse_opf_metadata(Path(tempdir))
            raw_bytes = extracted_path.read_bytes()
            html_text = _decode_txt_bytes(raw_bytes)
            chapters = _extract_html_to_chapters(html_text)
            return opf_title or file_path.stem, opf_author, opf_desc, chapters

        raise ValueError(
            f"Định dạng trích xuất từ '{file_path.name}' không được hỗ trợ: {ext or 'unknown'}"
        )
    finally:
        if tempdir:
            shutil.rmtree(tempdir, ignore_errors=True)


def extract_book(
    file_path: str | Path,
    lang_override: str = "auto",
    title_override: Optional[str] = None,
    author_override: Optional[str] = None,
) -> ExtractedBook:
    """Extract metadata, detected language/script, and cleaned chapters from an ebook file."""
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Không tìm thấy file sách: {path}")

    ext = path.suffix.lower()
    if ext not in _SUPPORTED_EXTS:
        raise ValueError(
            f"Định dạng file '{ext}' chưa được hỗ trợ. Hỗ trợ: {sorted(_SUPPORTED_EXTS)}"
        )

    if ext in _SUPPORTED_MOBI_EXTS:
        title, author, description, chapters = _extract_mobi(path)
    elif ext == ".epub":
        title, author, description, chapters = _extract_epub(path)
    elif ext == ".txt":
        title, author, description, chapters = _extract_txt(path)
    elif ext == ".docx":
        title, author, description, chapters = _extract_docx(path)
    else:
        raise ValueError(f"Định dạng không hỗ trợ: {ext}")

    if not chapters:
        raise ValueError(f"Không trích xuất được nội dung chương nào từ '{path.name}'.")

    # Polish chapter boundaries & generic titles for real MOBI/EPUB novels
    chapters = _maybe_resplit_kanji_chapters(chapters)
    chapters = _promote_short_opening_title(chapters)

    # Detect language and script from sample text across the first few chapters
    sample_parts: List[str] = []
    sample_len = 0
    for ch in chapters[:5]:
        for p in ch.paragraphs:
            sample_parts.append(p)
            sample_len += len(p)
            if sample_len >= 8000:
                break
        if sample_len >= 8000:
            break
    sample_text = "\n".join(sample_parts)

    if lang_override == "ja":
        language, script = "ja", "ja"
    elif lang_override == "de":
        language, script = "de", "de"
    elif lang_override == "zh-Hans":
        language, script = "zh", "zh-Hans"
    elif lang_override == "zh-Hant":
        language, script = "zh", "zh-Hant"
    else:
        language, script = detect_language_and_script(sample_text)

    final_title = _clean_text(title_override or "") or _clean_text(title) or path.stem
    final_author = _clean_text(author_override or "") if author_override is not None else _clean_text(author)

    return ExtractedBook(
        title=final_title,
        author=final_author,
        language=language,
        script=script,
        description=_clean_text(description),
        chapters=chapters,
    )

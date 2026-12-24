"""Japanese NLP analyzer using fugashi (unidic-lite) with katakana->hiragana furigana."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import List, Optional

logger = logging.getLogger(__name__)

# Japanese sentence splitter: split after 。！？!? including trailing closing quotes
_JA_SENT_SPLIT_RE = re.compile(r"([。！？!?]+[」』）】\)]*)")
_JA_PUNCT_CHARS = set("。、．，！？!?「」『』（）()【】［］[]《》〈〉・…―—–-〜～：:；;\"'“”‘’/\\|@#%^&*_+=<>~` \t\n\r\u3000")
_DIGIT_RE = re.compile(r"[0-9０-９]")
_KATA_START = 0x30A1
_KATA_END = 0x30F6
_HIRA_OFFSET = 0x60

# Map UniDic Japanese POS tags to concise English labels
_UNIDIC_POS_MAP = {
    "名詞": "noun",
    "代名詞": "pronoun",
    "動詞": "verb",
    "形容詞": "i-adj",
    "形状詞": "na-adj",
    "連体詞": "adnominal",
    "副詞": "adverb",
    "接続詞": "conjunction",
    "感動詞": "interjection",
    "助動詞": "auxiliary",
    "助詞": "particle",
    "接頭辞": "prefix",
    "接尾辞": "suffix",
    "記号": "symbol",
    "補助記号": "punct",
    "空白": "space",
}


def kata_to_hira(text: str) -> str:
    """Convert katakana characters to hiragana, leaving all other characters untouched."""
    out = []
    for ch in text:
        code = ord(ch)
        if _KATA_START <= code <= _KATA_END:
            out.append(chr(code - _HIRA_OFFSET))
        else:
            out.append(ch)
    return "".join(out)


def is_punctuation(text: str) -> bool:
    if not text or not text.strip():
        return True
    return all(ch in _JA_PUNCT_CHARS for ch in text)


def split_sentences_ja(text: str) -> List[str]:
    """Split a Japanese paragraph into sentences while preserving closing punctuation & quotes."""
    text = (text or "").strip()
    if not text:
        return []
    parts = _JA_SENT_SPLIT_RE.split(text)
    sentences: List[str] = []
    buf = ""
    for part in parts:
        if not part:
            continue
        if _JA_SENT_SPLIT_RE.fullmatch(part):
            buf += part
            if buf.strip():
                sentences.append(buf.strip())
            buf = ""
        else:
            if buf.strip():
                sentences.append(buf.strip())
            buf = part
    if buf.strip():
        sentences.append(buf.strip())
    return sentences if sentences else [text]


@dataclass
class AnalyzedToken:
    surface: str
    lemma: str
    reading: str  # hiragana (empty for punctuation)
    is_punct: bool
    pos: str


class JapaneseAnalyzer:
    """Japanese morphological analyzer powered by fugashi + unidic-lite."""

    def __init__(self) -> None:
        self._tagger = None
        self._backend = "none"
        self._init_backend()

    def _init_backend(self) -> None:
        try:
            import fugashi  # type: ignore

            try:
                self._tagger = fugashi.Tagger()
                # Smoke test
                _ = self._tagger("経済")
                self._backend = "fugashi"
                return
            except Exception as exc:
                logger.warning("fugashi Tagger() failed (%s); trying unidic_lite explicit dicdir", exc)
                import unidic_lite  # type: ignore

                self._tagger = fugashi.Tagger(f"-d {unidic_lite.DICDIR}")
                _ = self._tagger("経済")
                self._backend = "fugashi"
                return
        except Exception as exc:
            logger.warning("fugashi/unidic-lite unavailable (%s); trying janome fallback", exc)

        try:
            from janome.tokenizer import Tokenizer  # type: ignore

            self._tagger = Tokenizer()
            self._backend = "janome"
            return
        except Exception as exc:
            logger.warning("janome unavailable (%s); using regex fallback tokenizer", exc)
            self._backend = "regex"

    @property
    def backend(self) -> str:
        return self._backend

    def tokenize(self, text: str) -> List[AnalyzedToken]:
        text = (text or "").strip()
        if not text:
            return []

        if self._backend == "fugashi":
            return self._tokenize_fugashi(text)
        if self._backend == "janome":
            return self._tokenize_janome(text)
        return self._tokenize_regex(text)

    def _tokenize_fugashi(self, text: str) -> List[AnalyzedToken]:
        tokens: List[AnalyzedToken] = []
        for word in self._tagger(text):
            surface = word.surface
            if not surface or surface.isspace():
                continue
            feat = word.feature
            pos1 = getattr(feat, "pos1", "") or ""
            pos2 = getattr(feat, "pos2", "") or ""
            punct = pos1 in ("補助記号", "空白") or (pos1 == "記号" and is_punctuation(surface)) or is_punctuation(surface)
            if punct:
                tokens.append(AnalyzedToken(surface=surface, lemma=surface, reading="", is_punct=True, pos="punct"))
                continue

            # Lemma: prefer UniDic's `lemma` (base form, strip trailing -英語/etc. if hyphenated)
            raw_lemma = getattr(feat, "lemma", None) or getattr(feat, "orthBase", None) or surface
            lemma = raw_lemma.split("-")[0] if "-" in raw_lemma and not raw_lemma.startswith("-") else raw_lemma
            if not lemma or lemma == "*":
                lemma = surface

            # Reading: prefer surface pronunciation/kana for accurate furigana display
            raw_kana = getattr(feat, "kana", None) or getattr(feat, "pron", None) or ""
            if raw_kana and raw_kana != "*":
                reading = kata_to_hira(raw_kana)
            elif re.fullmatch(r"[\u30A0-\u30FFー]+", surface):
                reading = kata_to_hira(surface)
            elif re.fullmatch(r"[\u3040-\u309Fー]+", surface):
                reading = surface
            else:
                reading = ""

            if pos2 == "固有名詞":
                pos = "proper_noun"
            elif pos2 == "数詞" and _DIGIT_RE.search(surface):
                pos = "number"
            else:
                pos = _UNIDIC_POS_MAP.get(pos1, pos1 or "other")
            tokens.append(
                AnalyzedToken(
                    surface=surface,
                    lemma=lemma,
                    reading=reading,
                    is_punct=False,
                    pos=pos,
                )
            )
        return tokens

    def _tokenize_janome(self, text: str) -> List[AnalyzedToken]:
        tokens: List[AnalyzedToken] = []
        for tok in self._tagger.tokenize(text):
            surface = tok.surface
            if not surface or surface.isspace():
                continue
            pos_parts = tok.part_of_speech.split(",")
            pos1 = pos_parts[0]
            pos2 = pos_parts[1] if len(pos_parts) > 1 else ""
            punct = pos1 in ("記号", "補助記号") or is_punctuation(surface)
            if punct:
                tokens.append(AnalyzedToken(surface=surface, lemma=surface, reading="", is_punct=True, pos="punct"))
                continue
            lemma = tok.base_form if tok.base_form and tok.base_form != "*" else surface
            raw_reading = tok.reading if tok.reading and tok.reading != "*" else ""
            reading = kata_to_hira(raw_reading) if raw_reading else (
                kata_to_hira(surface) if re.fullmatch(r"[\u30A0-\u30FFー]+", surface) else (
                    surface if re.fullmatch(r"[\u3040-\u309Fー]+", surface) else ""
                )
            )
            if pos2 == "固有名詞":
                pos = "proper_noun"
            elif pos2 == "数詞" and _DIGIT_RE.search(surface):
                pos = "number"
            else:
                pos = _UNIDIC_POS_MAP.get(pos1, pos1 or "other")
            tokens.append(AnalyzedToken(surface=surface, lemma=lemma, reading=reading, is_punct=False, pos=pos))
        return tokens

    def _tokenize_regex(self, text: str) -> List[AnalyzedToken]:
        tokens: List[AnalyzedToken] = []
        pattern = re.compile(r"[\u4E00-\u9FFF々〆]+|[\u30A0-\u30FFー]+|[\u3040-\u309Fー]+|[A-Za-z0-9]+|[^\s]")
        for m in pattern.finditer(text):
            surface = m.group(0)
            if is_punctuation(surface):
                tokens.append(AnalyzedToken(surface=surface, lemma=surface, reading="", is_punct=True, pos="punct"))
                continue
            if re.fullmatch(r"[\u30A0-\u30FFー]+", surface):
                reading = kata_to_hira(surface)
            elif re.fullmatch(r"[\u3040-\u309Fー]+", surface):
                reading = surface
            else:
                reading = ""
            tokens.append(AnalyzedToken(surface=surface, lemma=surface, reading=reading, is_punct=False, pos="other"))
        return tokens

    def split_sentences(self, text: str) -> List[str]:
        return split_sentences_ja(text)

"""Chinese NLP analyzer using jieba + pypinyin + opencc (supports BOTH zh-Hans and zh-Hant)."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import List

logger = logging.getLogger(__name__)

# Chinese sentence splitter: keep trailing quotes/brackets with the sentence
_ZH_SENT_SPLIT_RE = re.compile(r"([。！？!?]+[”’」』）】\)\"]*)")
_ZH_PUNCT_CHARS = set("。，、；：？！…—–-（）()【】《》〈〉「」『』“”‘’\"'·．.,;:!?/\\|@#%^&*_+=<>~` \t\n\r\u3000")
_CJK_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")

_JIEBA_POS_MAP = {
    "n": "noun",
    "nr": "name",
    "ns": "place",
    "nt": "org",
    "nz": "proper_noun",
    "ng": "noun",
    "t": "time",
    "s": "space",
    "f": "loc",
    "v": "verb",
    "vd": "verb",
    "vn": "verb",
    "vg": "verb",
    "a": "adj",
    "ad": "adj",
    "an": "adj",
    "ag": "adj",
    "b": "adj",
    "d": "adverb",
    "r": "pronoun",
    "m": "number",
    "q": "classifier",
    "mq": "classifier",
    "p": "prep",
    "c": "conjunction",
    "u": "particle",
    "e": "interjection",
    "o": "onomatopoeia",
    "y": "modal",
    "w": "punct",
    "x": "punct",
    "eng": "foreign",
    "i": "idiom",
    "l": "phrase",
}


def is_punctuation(text: str) -> bool:
    if not text or not text.strip():
        return True
    return all(ch in _ZH_PUNCT_CHARS for ch in text)


def split_sentences_zh(text: str) -> List[str]:
    """Split a Chinese paragraph into sentences while preserving closing punctuation & quotes."""
    text = (text or "").strip()
    if not text:
        return []
    parts = _ZH_SENT_SPLIT_RE.split(text)
    sentences: List[str] = []
    buf = ""
    for part in parts:
        if not part:
            continue
        if _ZH_SENT_SPLIT_RE.fullmatch(part):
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
class ZhToken:
    surface: str        # Original script surface form (preserved verbatim)
    simplified: str     # Canonical Simplified form
    traditional: str    # Canonical Traditional form
    reading: str        # Tone-marked pinyin (space-separated syllables; empty for punct/ASCII)
    is_punct: bool
    pos: str


class ChineseAnalyzer:
    """Chinese analyzer handling both Simplified (zh-Hans) and Traditional (zh-Hant)."""

    def __init__(self) -> None:
        self._cc_t2s = None
        self._cc_s2t = None
        self._jieba = None
        self._pseg = None
        self._pinyin = None
        self._Style = None
        self._init_backends()

    def _init_backends(self) -> None:
        try:
            from opencc import OpenCC  # type: ignore

            self._cc_t2s = OpenCC("t2s")
            self._cc_s2t = OpenCC("s2t")
        except Exception as exc:
            logger.warning("opencc unavailable (%s); script conversion will be identity", exc)

        try:
            import jieba  # type: ignore
            import jieba.posseg as pseg  # type: ignore

            jieba.setLogLevel(logging.ERROR)
            self._jieba = jieba
            self._pseg = pseg
        except Exception as exc:
            logger.warning("jieba unavailable (%s); using character fallback", exc)

        try:
            from pypinyin import Style, pinyin  # type: ignore

            self._pinyin = pinyin
            self._Style = Style
        except Exception as exc:
            logger.warning("pypinyin unavailable (%s); pinyin readings will be empty", exc)

    def to_simplified(self, text: str) -> str:
        if not text:
            return ""
        if self._cc_t2s is not None:
            return self._cc_t2s.convert(text)
        return text

    def to_traditional(self, text: str) -> str:
        if not text:
            return ""
        if self._cc_s2t is not None:
            return self._cc_s2t.convert(text)
        return text

    def get_pinyin(self, text: str) -> str:
        if not text or not _CJK_RE.search(text):
            return ""
        if self._pinyin is None or self._Style is None:
            return ""
        syllables = self._pinyin(text, style=self._Style.TONE, heteronym=False, errors="ignore")
        flat = [s[0].strip() for s in syllables if s and s[0].strip()]
        return " ".join(flat)

    def tokenize(self, text: str, script: str = "zh-Hans") -> List[ZhToken]:
        """Segment Chinese text.

        For Traditional (zh-Hant) input, segmentation runs on the converted Simplified
        text (where jieba is far more accurate) and slices the original text using
        exact character offsets so `surface` preserves the original Traditional characters
        while `simplified` is canonical Simplified (and vocab key is `zh:<simplified>`).
        """
        text = (text or "").strip()
        if not text:
            return []

        is_hant = script == "zh-Hant"
        seg_input = self.to_simplified(text) if is_hant else text
        can_slice_original = len(seg_input) == len(text)

        raw_pairs: List[tuple[str, str]] = []
        if self._pseg is not None:
            for pair in self._pseg.cut(seg_input):
                raw_pairs.append((pair.word, pair.flag))
        else:
            for ch in seg_input:
                raw_pairs.append((ch, "w" if is_punctuation(ch) else "n"))

        tokens: List[ZhToken] = []
        cursor = 0
        for simp_word, flag in raw_pairs:
            wlen = len(simp_word)
            if not simp_word or simp_word.isspace():
                cursor += wlen
                continue

            if is_hant and can_slice_original:
                orig_surface = text[cursor: cursor + wlen]
            elif is_hant:
                orig_surface = self.to_traditional(simp_word)
            else:
                orig_surface = simp_word
            cursor += wlen

            punct = flag == "w" or is_punctuation(orig_surface)
            if punct:
                tokens.append(
                    ZhToken(
                        surface=orig_surface,
                        simplified=simp_word,
                        traditional=self.to_traditional(simp_word),
                        reading="",
                        is_punct=True,
                        pos="punct",
                    )
                )
                continue

            simp_canonical = self.to_simplified(orig_surface)
            trad_canonical = orig_surface if is_hant else self.to_traditional(simp_canonical)
            reading = self.get_pinyin(simp_canonical)
            pos = _JIEBA_POS_MAP.get(flag, _JIEBA_POS_MAP.get(flag[:1], "other"))
            tokens.append(
                ZhToken(
                    surface=orig_surface,
                    simplified=simp_canonical,
                    traditional=trad_canonical,
                    reading=reading,
                    is_punct=False,
                    pos=pos,
                )
            )
        return tokens

    def split_sentences(self, text: str) -> List[str]:
        return split_sentences_zh(text)

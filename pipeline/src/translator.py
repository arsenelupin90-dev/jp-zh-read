"""0-AI-quota automatic translator with Google gtx primary, fallbacks, and SQLite cache."""
from __future__ import annotations

import logging
import re
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

import requests

logger = logging.getLogger(__name__)

DEFAULT_CACHE_DB = Path(__file__).resolve().parents[1] / "cache" / "trans_cache.sqlite"
GTX_ENDPOINT = "https://translate.googleapis.com/translate_a/single"
MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get"
DEFAULT_BACKENDS = ("gtx", "deep_translator", "mymemory")
BATCH_MAX_CHARS = 900
RATE_LIMIT_KEYWORDS = ("too many requests", "429", "sorry", "captcha", "quota", "limit exceeded")
_PURE_ASCII_OR_NUM_RE = re.compile(r"^[0-9A-Za-z._%+/:,\-\s]+$")
_PURE_NUM_OR_PUNCT_RE = re.compile(r"^[0-9._%+/:,\-\s]+$")


def _vocab_backfill_priority(entry: dict) -> int:
    """4-tier priority: 0=missing both & leveled, 1=missing both, 2=leveled missing target, 3=other."""
    missing_vi = not entry.get("meanings_vi")
    missing_en = not entry.get("meanings_en")
    leveled = bool(entry.get("level"))
    if missing_vi and missing_en:
        return 0 if leveled else 1
    if leveled:
        return 2
    return 3


class TranslatorService:
    """Translates JA/ZH text (and EN glosses) to Vietnamese with persistent SQLite caching."""

    def __init__(
        self,
        cache_path: Optional[Path] = None,
        enabled: bool = True,
        target_lang: str = "vi",
        max_retries: int = 1,
        request_delay: float = 0.2,
        timeout: int = 12,
        backends: Tuple[str, ...] = DEFAULT_BACKENDS,
    ) -> None:
        self.cache_path = cache_path or DEFAULT_CACHE_DB
        self.enabled = enabled
        self.target_lang = target_lang
        self.max_retries = max_retries
        self.request_delay = request_delay
        self.timeout = timeout
        self.backends = tuple(backends)
        self._rate_limited_backends: Set[str] = set()
        self._conn: Optional[sqlite3.Connection] = None
        self._translators: Dict[str, object] = {}
        self._session = requests.Session()
        self._session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/124.0.0.0 Safari/537.36"
                )
            }
        )
        self._init_db()

    @property
    def _all_backends_limited(self) -> bool:
        return bool(self.backends) and all(b in self._rate_limited_backends for b in self.backends)

    def _init_db(self) -> None:
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.cache_path))
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS translations (
                src_lang TEXT NOT NULL,
                tgt_lang TEXT NOT NULL,
                src_text TEXT NOT NULL,
                translated TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (src_lang, tgt_lang, src_text)
            )
            """
        )
        self._conn.commit()

    def close(self) -> None:
        if self._conn is not None:
            self._conn.close()
            self._conn = None
        try:
            self._session.close()
        except Exception:
            pass

    def _cache_get(self, src_lang: str, src_text: str) -> Optional[str]:
        if self._conn is None:
            return None
        row = self._conn.execute(
            "SELECT translated FROM translations WHERE src_lang=? AND tgt_lang=? AND src_text=?",
            (src_lang, self.target_lang, src_text),
        ).fetchone()
        return row[0] if row else None

    def _cache_put(self, src_lang: str, src_text: str, translated: str) -> None:
        if self._conn is None or not translated:
            return
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self._conn.execute(
            """
            INSERT INTO translations (src_lang, tgt_lang, src_text, translated, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(src_lang, tgt_lang, src_text)
            DO UPDATE SET translated=excluded.translated, updated_at=excluded.updated_at
            """,
            (src_lang, self.target_lang, src_text, translated, now_iso),
        )
        self._conn.commit()

    @staticmethod
    def _normalize_src_lang(lang: str) -> str:
        if lang == "ja":
            return "ja"
        if lang == "de":
            return "de"
        if lang in ("zh-Hans", "zh", "zh-CN"):
            return "zh-CN"
        if lang in ("zh-Hant", "zh-TW"):
            return "zh-TW"
        if lang == "en":
            return "en"
        return "auto"

    @staticmethod
    def _is_rate_limit_error(msg: str) -> bool:
        low = (msg or "").lower()
        return any(k in low for k in RATE_LIMIT_KEYWORDS)

    def _get_deep_translator(self, src_lang: str):
        if src_lang not in self._translators:
            from deep_translator import GoogleTranslator  # type: ignore

            self._translators[src_lang] = GoogleTranslator(source=src_lang, target=self.target_lang)
        return self._translators[src_lang]

    def _call_gtx(self, text: str, norm_src: str) -> Optional[str]:
        """Call Google translate_a/single?client=gtx directly (primary free backend)."""
        params = {
            "client": "gtx",
            "sl": norm_src,
            "tl": self.target_lang,
            "dt": "t",
            "q": text,
        }
        resp = self._session.get(GTX_ENDPOINT, params=params, timeout=self.timeout)
        if resp.status_code in (403, 429, 503):
            self._rate_limited_backends.add("gtx")
            logger.warning(
                "Backend 'gtx' rate-limited (HTTP %s, %s -> %s); switching to fallback backends.",
                resp.status_code,
                norm_src,
                self.target_lang,
            )
            return None
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            return None
        translated = "".join(seg[0] for seg in data[0] if isinstance(seg, list) and seg and seg[0])
        return translated.strip() or None

    def _call_deep_translator(self, text: str, norm_src: str) -> Optional[str]:
        """Call deep-translator GoogleTranslator as secondary fallback."""
        translator = self._get_deep_translator(norm_src)
        res = translator.translate(text)
        if res and isinstance(res, str):
            return res.strip() or None
        return None

    def _call_mymemory(self, text: str, norm_src: str) -> Optional[str]:
        """Call free MyMemory API as tertiary fallback."""
        if norm_src == "auto":
            return None
        # MyMemory enforces a strict GET query limit (~500 bytes UTF-8)
        if len(text.encode("utf-8")) > 480:
            return None
        params = {
            "q": text,
            "langpair": f"{norm_src}|{self.target_lang}",
        }
        resp = self._session.get(MYMEMORY_ENDPOINT, params=params, timeout=self.timeout)
        if resp.status_code in (403, 429, 503):
            self._rate_limited_backends.add("mymemory")
            logger.warning(
                "Backend 'mymemory' rate-limited (HTTP %s, %s -> %s).",
                resp.status_code,
                norm_src,
                self.target_lang,
            )
            return None
        resp.raise_for_status()
        data = resp.json()
        if data.get("quotaFinished") or str(data.get("responseStatus")) == "429":
            self._rate_limited_backends.add("mymemory")
            logger.warning("Backend 'mymemory' quota exhausted (%s -> %s).", norm_src, self.target_lang)
            return None
        tr_text = ((data.get("responseData") or {}).get("translatedText") or "").strip()
        if not tr_text or "MYMEMORY WARNING" in tr_text.upper():
            if "MYMEMORY WARNING" in tr_text.upper():
                self._rate_limited_backends.add("mymemory")
            return None
        return tr_text

    def _call_backend(self, backend: str, text: str, norm_src: str) -> Optional[str]:
        if backend == "gtx":
            return self._call_gtx(text, norm_src)
        if backend == "deep_translator":
            return self._call_deep_translator(text, norm_src)
        if backend == "mymemory":
            return self._call_mymemory(text, norm_src)
        raise ValueError(f"Unknown translation backend: {backend}")

    def _translate_live(self, text: str, norm_src: str) -> str:
        """Attempt live translation across configured backends with per-backend rate-limit tracking."""
        for backend in self.backends:
            if backend in self._rate_limited_backends:
                continue
            for attempt in range(self.max_retries + 1):
                try:
                    if self.request_delay > 0:
                        time.sleep(self.request_delay)
                    res = self._call_backend(backend, text, norm_src)
                    if res:
                        return res
                    # Backend returned empty/None (possibly just marked rate-limited or unsupported input)
                    break
                except Exception as exc:
                    msg = str(exc)
                    if self._is_rate_limit_error(msg):
                        self._rate_limited_backends.add(backend)
                        logger.warning(
                            "Backend '%s' rate-limited/blocked (%s -> %s): %s; trying next backend.",
                            backend,
                            norm_src,
                            self.target_lang,
                            msg,
                        )
                        break
                    if attempt >= self.max_retries:
                        logger.warning(
                            "Backend '%s' failed (%s -> %s): %s; trying next backend.",
                            backend,
                            norm_src,
                            self.target_lang,
                            exc,
                        )
                        break
                    time.sleep(0.4 * (attempt + 1))
        return ""

    def translate(self, text: str, src_lang: str = "auto") -> str:
        """Translate a single string to Vietnamese, returning cached value or '' if disabled/failed."""
        cleaned = (text or "").strip()
        if not cleaned:
            return ""

        norm_src = self._normalize_src_lang(src_lang)
        cached = self._cache_get(norm_src, cleaned)
        if cached is not None:
            return cached

        if not self.enabled or self._all_backends_limited:
            return ""

        # Keep individual GET requests safely bounded
        if len(cleaned) > 1000:
            chunks = [cleaned[i : i + 850] for i in range(0, len(cleaned), 850)]
            translated_chunks = [self.translate(c, src_lang=norm_src) for c in chunks]
            joined = " ".join(c for c in translated_chunks if c).strip()
            if joined and all(translated_chunks):
                self._cache_put(norm_src, cleaned, joined)
            return joined

        res_clean = self._translate_live(cleaned, norm_src)
        if res_clean:
            self._cache_put(norm_src, cleaned, res_clean)
        return res_clean

    def translate_batch(
        self,
        texts: List[str],
        src_lang: str = "auto",
        max_batch_chars: int = BATCH_MAX_CHARS,
    ) -> Dict[str, str]:
        """Translate unique texts with caching and newline-delimited batching (~900 chars/batch)."""
        norm_src = self._normalize_src_lang(src_lang)
        results: Dict[str, str] = {}
        missing: List[str] = []
        seen = set()

        for t in texts:
            cleaned = (t or "").strip()
            if not cleaned or cleaned in seen:
                continue
            seen.add(cleaned)
            cached = self._cache_get(norm_src, cleaned)
            if cached is not None:
                results[cleaned] = cached
            else:
                missing.append(cleaned)

        if not missing or not self.enabled or self._all_backends_limited:
            for t in missing:
                results[t] = ""
            return results

        # Batch items via newline separator up to ~max_batch_chars per request
        batch: List[str] = []
        batch_len = 0
        batches: List[List[str]] = []
        for item in missing:
            if "\n" in item or len(item) > max_batch_chars // 2:
                if batch:
                    batches.append(batch)
                    batch = []
                    batch_len = 0
                batches.append([item])
                continue
            if batch and batch_len + len(item) + 1 > max_batch_chars:
                batches.append(batch)
                batch = []
                batch_len = 0
            batch.append(item)
            batch_len += len(item) + 1
        if batch:
            batches.append(batch)

        for grp in batches:
            if self._all_backends_limited:
                for orig in grp:
                    results[orig] = ""
                continue
            if len(grp) == 1:
                results[grp[0]] = self.translate(grp[0], src_lang=norm_src)
                continue
            joined = "\n".join(grp)
            translated = self._translate_live(joined, norm_src)
            if self._all_backends_limited and not translated:
                for orig in grp:
                    results[orig] = ""
                continue
            lines = [ln.strip() for ln in translated.splitlines()] if translated else []
            if len(lines) == len(grp):
                for orig, tr in zip(grp, lines):
                    if tr:
                        self._cache_put(norm_src, orig, tr)
                        results[orig] = tr
                    else:
                        results[orig] = ""
            else:
                # Fallback to individual calls if line count shifted or batch returned empty
                for orig in grp:
                    if self._all_backends_limited:
                        results[orig] = ""
                    else:
                        results[orig] = self.translate(orig, src_lang=norm_src)
        return results

    def backfill_vocab_vi(
        self,
        vocab: Dict[str, dict],
        max_new_lookups: int = 3000,
        frequency_map: Optional[Dict[str, int]] = None,
    ) -> int:
        """Fill missing meanings_vi for vocab entries using 4-tier priority and free cache hits."""
        if not self.enabled and self._conn is None:
            return 0

        freq = frequency_map or {}
        prioritized_items = sorted(
            vocab.items(),
            key=lambda kv: (_vocab_backfill_priority(kv[1]), -freq.get(kv[0], 0), kv[0]),
        )

        pending_by_lang: Dict[str, List[Tuple[str, str]]] = {}
        seen_new_texts: Dict[str, Set[str]] = {}
        new_lookup_count = 0
        filled = 0

        for vkey, entry in prioritized_items:
            if entry.get("meanings_vi"):
                continue
            if entry.get("meanings_en"):
                src_text = (entry["meanings_en"][0] or "").strip()
                src_lang = "en"
            else:
                lemma = (entry.get("lemma") or "").strip()
                entry_lang = entry.get("language")
                if entry_lang == "de":
                    if not lemma or len(lemma) > 24 or _PURE_NUM_OR_PUNCT_RE.match(lemma):
                        continue
                    src_lang = "de"
                else:
                    if not lemma or len(lemma) > 12 or _PURE_ASCII_OR_NUM_RE.match(lemma):
                        continue
                    src_lang = "ja" if entry_lang == "ja" else "zh-CN"
                src_text = lemma
            if not src_text:
                continue

            # Populate free cache hits without spending new lookup budget
            cached = self._cache_get(self._normalize_src_lang(src_lang), src_text)
            if cached:
                entry["meanings_vi"] = [cached]
                filled += 1
                continue

            if not self.enabled or self._all_backends_limited:
                continue

            lang_seen = seen_new_texts.setdefault(src_lang, set())
            if src_text not in lang_seen:
                if new_lookup_count >= max_new_lookups:
                    continue
                lang_seen.add(src_text)
                new_lookup_count += 1
            pending_by_lang.setdefault(src_lang, []).append((vkey, src_text))

        if not self.enabled or self._all_backends_limited:
            return filled

        for src_lang, pairs in pending_by_lang.items():
            if self._all_backends_limited:
                break
            texts = [t for _, t in pairs]
            tr_map = self.translate_batch(texts, src_lang=src_lang)
            for vkey, src_text in pairs:
                tr = (tr_map.get(src_text) or "").strip()
                if tr:
                    vocab[vkey]["meanings_vi"] = [tr]
                    filled += 1
        return filled

    def backfill_vocab_en(
        self,
        vocab: Dict[str, dict],
        max_new_lookups: int = 400,
        frequency_map: Optional[Dict[str, int]] = None,
    ) -> int:
        """Fill missing meanings_en for vocab entries using 4-tier priority and free cache hits.

        Delegates to a short-lived target_lang='en' TranslatorService sharing cache_path when
        called on a non-'en' instance. VI and EN caches coexist cleanly in trans_cache.sqlite.
        """
        if self.target_lang != "en":
            en_helper = TranslatorService(
                cache_path=self.cache_path,
                enabled=self.enabled,
                target_lang="en",
                max_retries=self.max_retries,
                request_delay=self.request_delay,
                timeout=self.timeout,
                backends=self.backends,
            )
            try:
                return en_helper.backfill_vocab_en(
                    vocab,
                    max_new_lookups=max_new_lookups,
                    frequency_map=frequency_map,
                )
            finally:
                en_helper.close()

        if not self.enabled and self._conn is None:
            return 0

        freq = frequency_map or {}
        prioritized_items = sorted(
            vocab.items(),
            key=lambda kv: (_vocab_backfill_priority(kv[1]), -freq.get(kv[0], 0), kv[0]),
        )

        pending_by_lang: Dict[str, List[Tuple[str, str]]] = {}
        seen_new_texts: Dict[str, Set[str]] = {}
        new_lookup_count = 0
        filled = 0

        for vkey, entry in prioritized_items:
            if entry.get("meanings_en"):
                continue
            entry_lang = entry.get("language")
            lemma = (entry.get("simplified") or entry.get("lemma") or "").strip() if entry_lang == "zh" else (entry.get("lemma") or "").strip()
            if entry_lang == "de":
                if not lemma or len(lemma) > 24 or _PURE_NUM_OR_PUNCT_RE.match(lemma):
                    continue
                src_lang = "de"
            else:
                if not lemma or len(lemma) > 12 or _PURE_ASCII_OR_NUM_RE.match(lemma):
                    continue
                src_lang = "ja" if entry_lang == "ja" else "zh-CN"

            # Populate free cache hits without spending new lookup budget
            cached = self._cache_get(self._normalize_src_lang(src_lang), lemma)
            if cached:
                entry["meanings_en"] = [cached]
                filled += 1
                continue

            if not self.enabled or self._all_backends_limited:
                continue

            lang_seen = seen_new_texts.setdefault(src_lang, set())
            if lemma not in lang_seen:
                if new_lookup_count >= max_new_lookups:
                    continue
                lang_seen.add(lemma)
                new_lookup_count += 1
            pending_by_lang.setdefault(src_lang, []).append((vkey, lemma))

        if not self.enabled or self._all_backends_limited:
            return filled

        for src_lang, pairs in pending_by_lang.items():
            if self._all_backends_limited:
                break
            texts = [t for _, t in pairs]
            tr_map = self.translate_batch(texts, src_lang=src_lang)
            for vkey, src_text in pairs:
                tr = (tr_map.get(src_text) or "").strip()
                if tr:
                    vocab[vkey]["meanings_en"] = [tr]
                    filled += 1
        return filled

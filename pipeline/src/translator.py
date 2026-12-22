"""0-AI-quota automatic translator using deep-translator (GoogleTranslator free) + SQLite cache."""
from __future__ import annotations

import logging
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

DEFAULT_CACHE_DB = Path(__file__).resolve().parents[1] / "cache" / "trans_cache.sqlite"


class TranslatorService:
    """Translates JA/ZH text (and EN glosses) to Vietnamese with persistent SQLite caching."""

    def __init__(
        self,
        cache_path: Optional[Path] = None,
        enabled: bool = True,
        target_lang: str = "vi",
        max_retries: int = 1,
        request_delay: float = 0.35,
    ) -> None:
        self.cache_path = cache_path or DEFAULT_CACHE_DB
        self.enabled = enabled
        self.target_lang = target_lang
        self.max_retries = max_retries
        self.request_delay = request_delay
        self._rate_limited = False
        self._conn: Optional[sqlite3.Connection] = None
        self._translators: Dict[str, object] = {}
        self._init_db()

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
        if lang in ("zh-Hans", "zh", "zh-CN"):
            return "zh-CN"
        if lang in ("zh-Hant", "zh-TW"):
            return "zh-TW"
        if lang == "en":
            return "en"
        return "auto"

    def _get_translator(self, src_lang: str):
        if src_lang not in self._translators:
            from deep_translator import GoogleTranslator  # type: ignore

            self._translators[src_lang] = GoogleTranslator(source=src_lang, target=self.target_lang)
        return self._translators[src_lang]

    def translate(self, text: str, src_lang: str = "auto") -> str:
        """Translate a single string to Vietnamese, returning cached value or '' if disabled/failed."""
        cleaned = (text or "").strip()
        if not cleaned:
            return ""

        norm_src = self._normalize_src_lang(src_lang)
        cached = self._cache_get(norm_src, cleaned)
        if cached is not None:
            return cached

        if not self.enabled or self._rate_limited:
            return ""

        # GoogleTranslator GET URL limit: keep requests well under ~1500 chars
        if len(cleaned) > 1200:
            chunks = [cleaned[i: i + 1000] for i in range(0, len(cleaned), 1000)]
            translated_chunks = [self.translate(c, src_lang=norm_src) for c in chunks]
            return " ".join(c for c in translated_chunks if c).strip()

        for attempt in range(self.max_retries + 1):
            try:
                if self.request_delay > 0:
                    time.sleep(self.request_delay)
                translator = self._get_translator(norm_src)
                res = translator.translate(cleaned)
                if res and isinstance(res, str):
                    res_clean = res.strip()
                    self._cache_put(norm_src, cleaned, res_clean)
                    return res_clean
            except Exception as exc:
                msg = str(exc).lower()
                # Trip circuit breaker immediately on rate-limit / anti-bot responses
                if any(k in msg for k in ("too many requests", "429", "sorry", "captcha")):
                    self._rate_limited = True
                    logger.warning(
                        "Translation provider rate-limited/blocked (%s -> %s); "
                        "pausing live translation calls for the remainder of this run (cached entries still used).",
                        norm_src,
                        self.target_lang,
                    )
                    return ""
                if attempt >= self.max_retries:
                    logger.warning("Translation failed (%s -> %s): %s", norm_src, self.target_lang, exc)
                    return ""
                time.sleep(0.5 * (attempt + 1))
        return ""

    def translate_batch(self, texts: List[str], src_lang: str = "auto") -> Dict[str, str]:
        """Translate unique texts with caching and newline-delimited batching to minimize HTTP calls."""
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

        if not missing or not self.enabled or self._rate_limited:
            for t in missing:
                results[t] = ""
            return results

        # Batch small/medium items via newline separator (avoid splitting items that contain newlines)
        batch: List[str] = []
        batch_len = 0
        batches: List[List[str]] = []
        for item in missing:
            if "\n" in item or len(item) > 250:
                if batch:
                    batches.append(batch)
                    batch = []
                    batch_len = 0
                batches.append([item])
                continue
            if batch and batch_len + len(item) + 1 > 600:
                batches.append(batch)
                batch = []
                batch_len = 0
            batch.append(item)
            batch_len += len(item) + 1
        if batch:
            batches.append(batch)

        for grp in batches:
            if self._rate_limited:
                for orig in grp:
                    results[orig] = ""
                continue
            if len(grp) == 1:
                results[grp[0]] = self.translate(grp[0], src_lang=norm_src)
                continue
            joined = "\n".join(grp)
            translated = self.translate(joined, src_lang=norm_src)
            if self._rate_limited:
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
                # Fallback to individual calls if line count shifted
                for orig in grp:
                    if self._rate_limited:
                        results[orig] = ""
                    else:
                        results[orig] = self.translate(orig, src_lang=norm_src)
        return results

    def backfill_vocab_vi(self, vocab: Dict[str, dict], max_new_lookups: int = 120) -> int:
        """Fill missing meanings_vi for vocab entries using lemma or first English gloss."""
        if not self.enabled:
            return 0
        candidates_by_lang: Dict[str, List[tuple[str, str]]] = {}
        count = 0
        for vkey, entry in vocab.items():
            if entry.get("meanings_vi"):
                continue
            if count >= max_new_lookups:
                break
            if entry.get("meanings_en"):
                src_text = entry["meanings_en"][0]
                src_lang = "en"
            else:
                # Translate lemma directly for short meaningful words
                lemma = (entry.get("lemma") or "").strip()
                if not lemma or len(lemma) > 12:
                    continue
                src_text = lemma
                src_lang = "ja" if entry.get("language") == "ja" else "zh-CN"
            candidates_by_lang.setdefault(src_lang, []).append((vkey, src_text))
            count += 1

        filled = 0
        for src_lang, pairs in candidates_by_lang.items():
            texts = [t for _, t in pairs]
            tr_map = self.translate_batch(texts, src_lang=src_lang)
            for vkey, src_text in pairs:
                tr = (tr_map.get(src_text) or "").strip()
                if tr:
                    vocab[vkey]["meanings_vi"] = [tr]
                    filled += 1
        return filled

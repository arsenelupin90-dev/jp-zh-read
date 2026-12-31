"""Daily incremental vocabulary enrichment (offline dict + quota-capped VI/EN backfill)."""
from __future__ import annotations

import gzip
import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.models import SCHEMA_VERSION, validate_content_pack
from pipeline.src.packager import write_pack_and_manifest
from pipeline.src.translator import TranslatorService

logger = logging.getLogger(__name__)

VOCAB_ENRICHMENT_PACK_ID = "pack_vocab_enrichment"
VOCAB_ENRICHMENT_FILENAME = f"{VOCAB_ENRICHMENT_PACK_ID}.json.gz"
DEFAULT_VOCAB_BACKLOG_PATH = Path(__file__).resolve().parents[1] / "config" / "vocab_backlog.json"

VOCAB_STUB_FIELDS = (
    "lemma",
    "language",
    "reading",
    "simplified",
    "traditional",
    "han_viet",
    "level",
    "pos",
    "meanings_vi",
    "meanings_en",
)

_PURE_ASCII_OR_NUM_RE = re.compile(r"^[0-9A-Za-z._%+/:,\-\s]+$")
_DE_LETTER_RE = re.compile(r"[A-Za-zÄÖÜäöüß]")
_DIGIT_RE = re.compile(r"\d")


def _clean_meanings(value: Any) -> List[str]:
    if not isinstance(value, list):
        return []
    out: List[str] = []
    for item in value:
        s = str(item).strip() if item is not None else ""
        if s and s not in out:
            out.append(s)
    return out


def _make_stub(vkey: str, entry: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Return a minimal schema-compliant vocab stub (ZERO book/article prose)."""
    if not isinstance(vkey, str) or not vkey.startswith(("ja:", "zh:", "de:")):
        return None
    if not isinstance(entry, dict):
        return None

    if vkey.startswith("ja:"):
        lang = "ja"
    elif vkey.startswith("de:"):
        lang = "de"
    else:
        lang = "zh"
    key_lemma = vkey.split(":", 1)[1]
    if not key_lemma:
        return None

    if lang in ("ja", "de"):
        lemma = key_lemma
        simplified = None
        traditional = None
    else:
        simplified = key_lemma
        lemma = key_lemma
        trad_raw = entry.get("traditional")
        traditional = str(trad_raw).strip() if trad_raw else simplified

    reading = str(entry.get("reading") or "").strip()
    han_viet_raw = entry.get("han_viet")
    han_viet = str(han_viet_raw).strip() if han_viet_raw else None
    level_raw = entry.get("level")
    level = str(level_raw).strip() if level_raw else None
    pos = str(entry.get("pos") or "other").strip() or "other"

    return {
        "lemma": lemma,
        "language": lang,
        "reading": reading,
        "simplified": simplified,
        "traditional": traditional,
        "han_viet": han_viet,
        "level": level,
        "pos": pos,
        "meanings_vi": _clean_meanings(entry.get("meanings_vi")),
        "meanings_en": _clean_meanings(entry.get("meanings_en")),
    }


def _merge_entry_fields(base: Dict[str, Any], incoming: Dict[str, Any]) -> Dict[str, Any]:
    """Merge non-empty fields from incoming onto base without discarding existing values."""
    merged = dict(base)
    for field in ("reading", "simplified", "traditional", "han_viet", "level"):
        cur = merged.get(field)
        inc = incoming.get(field)
        if not cur and inc:
            merged[field] = inc

    cur_pos = (merged.get("pos") or "").strip()
    inc_pos = (incoming.get("pos") or "").strip()
    if (not cur_pos or cur_pos == "other") and inc_pos and inc_pos != "other":
        merged["pos"] = inc_pos
    elif not cur_pos:
        merged["pos"] = "other"

    if not merged.get("meanings_vi") and incoming.get("meanings_vi"):
        merged["meanings_vi"] = _clean_meanings(incoming.get("meanings_vi"))
    if not merged.get("meanings_en") and incoming.get("meanings_en"):
        merged["meanings_en"] = _clean_meanings(incoming.get("meanings_en"))

    return merged


def _is_missing_any_meaning(entry: Dict[str, Any]) -> bool:
    return not entry.get("meanings_vi") or not entry.get("meanings_en")


def _is_enrichable_stub(vkey: str, stub: Dict[str, Any]) -> bool:
    lemma = (stub.get("lemma") or "").strip()
    if not lemma:
        return False
    if stub.get("language") == "de":
        return bool(_DE_LETTER_RE.search(lemma)) and not _DIGIT_RE.search(lemma)
    if _PURE_ASCII_OR_NUM_RE.match(lemma):
        return False
    return True


def load_enrichment_patch(feed_dir: Path) -> Dict[str, Dict[str, Any]]:
    """Load existing docs/feed/packs/pack_vocab_enrichment.json.gz vocab dict if present."""
    patch_path = Path(feed_dir) / "packs" / VOCAB_ENRICHMENT_FILENAME
    if not patch_path.exists():
        return {}
    try:
        with gzip.open(patch_path, "rt", encoding="utf-8") as f:
            data = json.load(f)
        raw_vocab = data.get("vocab", {}) if isinstance(data, dict) else {}
        result: Dict[str, Dict[str, Any]] = {}
        for vkey, entry in raw_vocab.items():
            stub = _make_stub(vkey, entry)
            if stub is not None:
                result[vkey] = stub
        return result
    except Exception as exc:
        logger.warning("Could not load enrichment patch %s (%s); starting fresh.", patch_path, exc)
        return {}


def load_vocab_backlog(backlog_path: Optional[Path]) -> Dict[str, Dict[str, Any]]:
    """Load headword stubs from pipeline/config/vocab_backlog.json if present."""
    if backlog_path is None:
        return {}
    path = Path(backlog_path)
    if not path.exists():
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            return {}
        out: Dict[str, Dict[str, Any]] = {}
        for vkey, entry in raw.items():
            stub = _make_stub(vkey, entry)
            if stub is not None:
                out[vkey] = stub
        return out
    except Exception as exc:
        logger.warning("Could not load vocab backlog %s (%s); ignoring.", path, exc)
        return {}


def save_vocab_backlog(backlog: Dict[str, Dict[str, Any]], backlog_path: Path) -> Path:
    """Write minimal compact JSON headword stubs (no indentation, sorted keys)."""
    path = Path(backlog_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    clean: Dict[str, Dict[str, Any]] = {}
    for vkey in sorted(backlog.keys()):
        stub = _make_stub(vkey, backlog[vkey])
        if stub is not None:
            clean[vkey] = stub
    payload = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
    path.write_text(payload, encoding="utf-8")
    return path


def collect_missing_vocab(
    feed_dir: Path,
    backlog_path: Optional[Path] = None,
) -> Tuple[Dict[str, dict], Dict[str, int]]:
    """Collect all vocab entries across news packs and backlog still missing VI or EN meanings."""
    feed_dir = Path(feed_dir)
    packs_dir = feed_dir / "packs"
    existing_enriched = load_enrichment_patch(feed_dir)

    candidates: Dict[str, Dict[str, Any]] = {}
    frequency_map: Dict[str, int] = {}

    if packs_dir.exists():
        for pack_file in sorted(packs_dir.glob("pack_*.json.gz")):
            if pack_file.name == VOCAB_ENRICHMENT_FILENAME:
                continue
            try:
                with gzip.open(pack_file, "rt", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception as exc:
                logger.warning("Skipping unreadable pack %s: %s", pack_file, exc)
                continue
            vocab = data.get("vocab", {}) if isinstance(data, dict) else {}
            for vkey, entry in vocab.items():
                stub = _make_stub(vkey, entry)
                if stub is None:
                    continue
                frequency_map[vkey] = frequency_map.get(vkey, 0) + 1
                if vkey in candidates:
                    candidates[vkey] = _merge_entry_fields(candidates[vkey], stub)
                else:
                    candidates[vkey] = stub

    backlog = load_vocab_backlog(backlog_path)
    for vkey, stub in backlog.items():
        if vkey not in frequency_map:
            frequency_map[vkey] = 1
        if vkey in candidates:
            candidates[vkey] = _merge_entry_fields(candidates[vkey], stub)
        else:
            candidates[vkey] = stub

    # Overlay any previously enriched fields
    missing_vocab: Dict[str, dict] = {}
    for vkey, entry in candidates.items():
        if vkey in existing_enriched:
            entry = _merge_entry_fields(entry, existing_enriched[vkey])
        if _is_missing_any_meaning(entry):
            missing_vocab[vkey] = entry

    return missing_vocab, frequency_map


def merge_book_vocab_backlog(
    vocab: Dict[str, dict],
    backlog_path: Path = DEFAULT_VOCAB_BACKLOG_PATH,
    existing_enriched: Optional[Dict[str, dict]] = None,
) -> int:
    """Merge book vocab entries missing VI or EN meanings into compact headword backlog JSON."""
    backlog = load_vocab_backlog(backlog_path)
    enriched = existing_enriched or {}

    for vkey, entry in vocab.items():
        stub = _make_stub(vkey, entry)
        if stub is None or not _is_enrichable_stub(vkey, stub):
            continue
        if vkey in enriched:
            stub = _merge_entry_fields(stub, enriched[vkey])
        if _is_missing_any_meaning(stub):
            if vkey in backlog:
                backlog[vkey] = _merge_entry_fields(backlog[vkey], stub)
            else:
                backlog[vkey] = stub
        elif vkey in backlog:
            del backlog[vkey]

    # Also prune any backlog entry that is now fully enriched via existing_enriched
    if enriched:
        for vkey in list(backlog.keys()):
            if vkey in enriched:
                merged = _merge_entry_fields(backlog[vkey], enriched[vkey])
                if not _is_missing_any_meaning(merged):
                    del backlog[vkey]
                else:
                    backlog[vkey] = merged

    save_vocab_backlog(backlog, backlog_path)
    return len(backlog)


def export_book_vocab_backlog(
    books_dir: Path,
    backlog_path: Path = DEFAULT_VOCAB_BACKLOG_PATH,
    existing_enriched: Optional[Dict[str, dict]] = None,
) -> int:
    """Scan books_dir/*.book.json.gz and export ONLY minimal missing headword stubs."""
    books_dir = Path(books_dir)
    combined_vocab: Dict[str, dict] = {}
    if books_dir.exists():
        for book_file in sorted(books_dir.glob("*.book.json.gz")):
            try:
                with gzip.open(book_file, "rt", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception as exc:
                logger.warning("Skipping unreadable book pack %s: %s", book_file, exc)
                continue
            vocab = data.get("vocab", {}) if isinstance(data, dict) else {}
            for vkey, entry in vocab.items():
                stub = _make_stub(vkey, entry)
                if stub is None or not _is_enrichable_stub(vkey, stub):
                    continue
                if vkey in combined_vocab:
                    combined_vocab[vkey] = _merge_entry_fields(combined_vocab[vkey], stub)
                else:
                    combined_vocab[vkey] = stub
    return merge_book_vocab_backlog(
        combined_vocab,
        backlog_path=backlog_path,
        existing_enriched=existing_enriched,
    )


def _offline_relookup_entry(dict_lookup: DictionaryLookup, vkey: str, entry: Dict[str, Any]) -> bool:
    """Attempt 0-quota offline dictionary recovery for an entry. Returns True if VI or EN was gained."""
    had_vi = bool(entry.get("meanings_vi"))
    had_en = bool(entry.get("meanings_en"))
    if entry.get("language") == "ja":
        found = dict_lookup.lookup_ja(
            lemma=entry.get("lemma") or vkey.split(":", 1)[1],
            default_reading=entry.get("reading") or "",
            default_pos=entry.get("pos") or "other",
        )
    elif entry.get("language") == "de":
        found = dict_lookup.lookup_de(
            lemma_or_surface=entry.get("lemma") or vkey.split(":", 1)[1],
            default_pos=entry.get("pos") or "other",
        )
    else:
        simp = entry.get("simplified") or entry.get("lemma") or vkey.split(":", 1)[1]
        found = dict_lookup.lookup_zh(
            simplified=simp,
            traditional=entry.get("traditional") or simp,
            reading=entry.get("reading") or "",
            default_pos=entry.get("pos") or "other",
        )

    merged = _merge_entry_fields(entry, found)
    entry.clear()
    entry.update(merged)
    gained_vi = (not had_vi) and bool(entry.get("meanings_vi"))
    gained_en = (not had_en) and bool(entry.get("meanings_en"))
    return gained_vi or gained_en


def enrich_vocab_daily(
    feed_dir: Path,
    dict_lookup: DictionaryLookup,
    vi_translator: TranslatorService,
    en_translator: Optional[TranslatorService] = None,
    backlog_path: Optional[Path] = None,
    max_vi_lookups: int = 400,
    max_en_lookups: int = 400,
    pack_date: Optional[str] = None,
) -> Dict[str, Any]:
    """Run daily 0-AI-quota vocab enrichment and update pack_vocab_enrichment.json.gz."""
    feed_dir = Path(feed_dir)
    existing_enriched = load_enrichment_patch(feed_dir)
    missing_vocab, frequency_map = collect_missing_vocab(feed_dir, backlog_path=backlog_path)
    scanned_missing = len(missing_vocab)

    # Step 1: 0-quota offline dictionary re-lookup
    offline_filled = 0
    for vkey, entry in missing_vocab.items():
        if _offline_relookup_entry(dict_lookup, vkey, entry):
            offline_filled += 1

    # Step 2: Quota-capped VI backfill
    vi_filled = 0
    if max_vi_lookups > 0:
        vi_filled = vi_translator.backfill_vocab_vi(
            missing_vocab,
            max_new_lookups=max_vi_lookups,
            frequency_map=frequency_map,
        )

    # Step 3: Quota-capped EN backfill
    en_filled = 0
    if max_en_lookups > 0:
        owns_en_tr = en_translator is None
        en_tr = en_translator or TranslatorService(
            cache_path=vi_translator.cache_path,
            enabled=vi_translator.enabled,
            target_lang="en",
            max_retries=vi_translator.max_retries,
            request_delay=vi_translator.request_delay,
            timeout=vi_translator.timeout,
            backends=vi_translator.backends,
        )
        try:
            en_filled = en_tr.backfill_vocab_en(
                missing_vocab,
                max_new_lookups=max_en_lookups,
                frequency_map=frequency_map,
            )
        finally:
            if owns_en_tr:
                en_tr.close()

    # Step 4: Merge enriched entries cumulatively and write pack_vocab_enrichment.json.gz
    cumulative_enriched: Dict[str, Dict[str, Any]] = {
        vkey: dict(entry) for vkey, entry in existing_enriched.items()
    }
    for vkey, entry in missing_vocab.items():
        if entry.get("meanings_vi") or entry.get("meanings_en"):
            stub = _make_stub(vkey, entry)
            if stub is None:
                continue
            if vkey in cumulative_enriched:
                cumulative_enriched[vkey] = _merge_entry_fields(cumulative_enriched[vkey], stub)
            else:
                cumulative_enriched[vkey] = stub

    remaining_missing_vi = sum(1 for e in missing_vocab.values() if not e.get("meanings_vi"))
    remaining_missing_en = sum(1 for e in missing_vocab.values() if not e.get("meanings_en"))

    pack_file_path = feed_dir / "packs" / VOCAB_ENRICHMENT_FILENAME
    has_changes = cumulative_enriched != existing_enriched
    should_write = bool(cumulative_enriched) and (has_changes or not pack_file_path.exists())

    pack_path: Optional[Path] = pack_file_path if pack_file_path.exists() else None
    wrote_patch = False
    if should_write and not (
        scanned_missing == 0 and pack_file_path.exists()
    ) and not (
        offline_filled == 0
        and vi_filled == 0
        and en_filled == 0
        and not has_changes
        and pack_file_path.exists()
    ):
        now = datetime.now(timezone.utc)
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        date_str = (pack_date or "").strip() or now.strftime("%Y-%m-%d")
        pack = {
            "schema_version": SCHEMA_VERSION,
            "pack_id": VOCAB_ENRICHMENT_PACK_ID,
            "generated_at": now_iso,
            "articles": [],
            "vocab": dict(sorted(cumulative_enriched.items())),
        }
        validate_content_pack(pack)
        pack_path, _ = write_pack_and_manifest(
            pack=pack,
            out_dir=feed_dir,
            pack_date=date_str,
        )
        wrote_patch = True

    # Step 5: Prune fully-enriched entries from backlog (and keep partial updates)
    if backlog_path is not None and Path(backlog_path).exists():
        backlog = load_vocab_backlog(backlog_path)
        changed = False
        for vkey in list(backlog.keys()):
            if vkey in cumulative_enriched:
                merged = _merge_entry_fields(backlog[vkey], cumulative_enriched[vkey])
                if not _is_missing_any_meaning(merged):
                    del backlog[vkey]
                    changed = True
                elif merged != backlog[vkey]:
                    backlog[vkey] = merged
                    changed = True
        if changed:
            save_vocab_backlog(backlog, Path(backlog_path))

    return {
        "scanned_missing": scanned_missing,
        "offline_filled": offline_filled,
        "vi_filled": vi_filled,
        "en_filled": en_filled,
        "remaining_missing_vi": remaining_missing_vi,
        "remaining_missing_en": remaining_missing_en,
        "total_in_patch": len(cumulative_enriched),
        "pack_path": str(pack_path) if pack_path else None,
        "wrote_patch": wrote_patch,
    }

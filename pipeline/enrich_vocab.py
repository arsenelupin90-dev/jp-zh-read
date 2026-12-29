"""Standalone CLI for periodic vocabulary enrichment (decoupled from news scraping)."""
from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import List, Optional

# Ensure repo root is on sys.path when invoked as `python pipeline/enrich_vocab.py`
REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.src.dictionaries.builder import DICT_CACHE_DIR, build_all_dictionaries
from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.translator import TranslatorService
from pipeline.src.vocab_enricher import DEFAULT_VOCAB_BACKLOG_PATH, enrich_vocab_daily


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Periodically enrich missing VI/EN vocabulary meanings across feed packs and book backlog."
    )
    parser.add_argument(
        "--feed-dir",
        type=str,
        default="docs/feed",
        help="Feed directory containing manifest.json and packs/ (default: docs/feed).",
    )
    parser.add_argument(
        "--backlog",
        type=str,
        default=str(DEFAULT_VOCAB_BACKLOG_PATH),
        help="Path to compact book vocab headword backlog JSON.",
    )
    parser.add_argument(
        "--vi-quota",
        type=int,
        default=300,
        help="Maximum new live VI translation lookups per run (default: 300).",
    )
    parser.add_argument(
        "--en-quota",
        type=int,
        default=300,
        help="Maximum new live EN translation lookups per run (default: 300).",
    )
    parser.add_argument(
        "--no-translate",
        action="store_true",
        help="Disable online translator calls (offline dict + SQLite cache only).",
    )
    parser.add_argument(
        "--no-auto-dict",
        action="store_true",
        help="Skip automatically building missing offline dictionary caches.",
    )
    parser.add_argument(
        "--date",
        type=str,
        default="",
        help="Override enrichment pack date (YYYY-MM-DD). Default: today UTC.",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Enable debug logging.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    logger = logging.getLogger("enrich_vocab")

    required_dicts = ("cedict.json", "jmdict.json", "hsk30.json", "jlpt.json")
    missing_dicts = [name for name in required_dicts if not (DICT_CACHE_DIR / name).exists()]
    if missing_dicts and not args.no_auto_dict:
        logger.info("Missing offline dictionary caches (%s); auto-building...", ", ".join(missing_dicts))
        summary = build_all_dictionaries()
        print(json.dumps({"dict_build": summary}, ensure_ascii=False, indent=2))
    elif missing_dicts:
        logger.warning(
            "Running with missing dictionary caches (%s) due to --no-auto-dict.",
            ", ".join(missing_dicts),
        )

    feed_dir = Path(args.feed_dir)
    backlog_path = Path(args.backlog) if args.backlog and args.backlog.strip() else None

    translator = TranslatorService(enabled=not args.no_translate)
    try:
        dict_lookup = DictionaryLookup()
        stats = enrich_vocab_daily(
            feed_dir=feed_dir,
            dict_lookup=dict_lookup,
            vi_translator=translator,
            backlog_path=backlog_path,
            max_vi_lookups=max(0, args.vi_quota),
            max_en_lookups=max(0, args.en_quota),
            pack_date=args.date.strip() or None,
        )
    finally:
        translator.close()

    print("\n=== Periodic Vocab Enrichment ===")
    print(f"  Scanned missing     : {stats['scanned_missing']}")
    print(f"  Offline dict filled : {stats['offline_filled']}")
    print(f"  VI filled           : {stats['vi_filled']}")
    print(f"  EN filled           : {stats['en_filled']}")
    print(f"  Remaining missing VI: {stats['remaining_missing_vi']}")
    print(f"  Remaining missing EN: {stats['remaining_missing_en']}")
    print(f"  Total in patch      : {stats['total_in_patch']}")
    print(f"  Wrote patch         : {stats['wrote_patch']}")
    print(f"  Patch path          : {stats['pack_path']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

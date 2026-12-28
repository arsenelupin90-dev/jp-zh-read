"""CLI entry point for the offline Japanese & Chinese news & dictionary pipeline."""
from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import List, Optional

# Ensure repo root is on sys.path when invoked as `python pipeline/run_pipeline.py`
REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.src.dictionaries.builder import DICT_CACHE_DIR, build_all_dictionaries
from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.packager import Packager, build_demo_articles, write_pack_and_manifest
from pipeline.src.scrapers.fetcher import NewsFetcher, load_sources_config
from pipeline.src.translator import TranslatorService
from pipeline.src.vocab_enricher import DEFAULT_VOCAB_BACKLOG_PATH, enrich_vocab_daily


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Automated JA/ZH news scraping, NLP tokenization, Hán-Việt & dictionary packager."
    )
    parser.add_argument(
        "--sources",
        type=str,
        default="",
        help="Comma-separated source IDs (e.g. asahi,mainichi,jiji,sankei,thepaper,infzm,zaobao,udn). Default: all.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=2,
        help="Maximum articles to fetch per source (default: 2).",
    )
    parser.add_argument(
        "--no-translate",
        action="store_true",
        help="Disable online GoogleTranslator calls (use cached translations only).",
    )
    parser.add_argument(
        "--build-dict",
        action="store_true",
        help="Download/refresh offline CC-CEDICT, JMdict, JLPT, and HSK 3.0 caches before running.",
    )
    parser.add_argument(
        "--no-auto-dict",
        action="store_true",
        help="Skip automatically building missing offline dictionary caches (debug/offline fallback only).",
    )
    parser.add_argument(
        "--out",
        type=str,
        default="docs/feed",
        help="Output feed directory containing manifest.json and packs/ (default: docs/feed).",
    )
    parser.add_argument(
        "--sample-out",
        type=str,
        default="pipeline/output/sample_pack.json",
        help="Path for uncompressed sample pack JSON (default: pipeline/output/sample_pack.json).",
    )
    parser.add_argument(
        "--demo-if-blocked",
        action="store_true",
        help="Use built-in demo news articles if ALL live sources fail or return 0 articles.",
    )
    parser.add_argument(
        "--date",
        type=str,
        default="",
        help="Override pack date (YYYY-MM-DD). Default: today UTC.",
    )
    parser.add_argument(
        "--enrich-vi-quota",
        type=int,
        default=400,
        help="Daily quota for new VI vocab backfill lookups (default: 400).",
    )
    parser.add_argument(
        "--enrich-en-quota",
        type=int,
        default=400,
        help="Daily quota for new EN vocab backfill lookups (default: 400).",
    )
    parser.add_argument(
        "--no-enrich",
        action="store_true",
        help="Skip daily incremental vocab enrichment patch.",
    )
    parser.add_argument(
        "--vocab-backlog",
        type=str,
        default=str(DEFAULT_VOCAB_BACKLOG_PATH),
        help="Path to headword-only vocab backlog JSON (default: pipeline/config/vocab_backlog.json).",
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
    logger = logging.getLogger("run_pipeline")

    required_dicts = ("cedict.json", "jmdict.json", "hsk30.json", "jlpt.json")
    missing_dicts = [name for name in required_dicts if not (DICT_CACHE_DIR / name).exists()]

    if args.build_dict or (missing_dicts and not args.no_auto_dict):
        if missing_dicts and not args.build_dict:
            logger.info("Missing offline dictionary caches (%s); auto-building...", ", ".join(missing_dicts))
        else:
            logger.info("Building offline dictionaries...")
        summary = build_all_dictionaries()
        print(json.dumps({"dict_build": summary}, ensure_ascii=False, indent=2))
    elif missing_dicts:
        logger.warning(
            "Running with missing dictionary caches (%s) due to --no-auto-dict; level coverage will be limited.",
            ", ".join(missing_dicts),
        )

    all_sources = load_sources_config()
    if args.sources.strip():
        wanted = {s.strip() for s in args.sources.split(",") if s.strip()}
        sources = [s for s in all_sources if s["id"] in wanted]
        if not sources:
            logger.error("No matching sources for --sources=%s", args.sources)
            return 2
    else:
        sources = all_sources

    fetcher = NewsFetcher(timeout=12, request_delay=0.35)
    raw_articles, statuses = fetcher.fetch_all(sources, limit_per_source=max(1, args.limit))

    print("\n=== Live Source Status ===")
    for st in statuses:
        err_preview = f" | err={st.errors[0]}" if st.errors else ""
        print(
            f"  - {st.source_id:<8} ({st.source_name}, {st.script:<7}): "
            f"status={st.status:<11} fetched={st.fetched} skipped_paywall={st.skipped_paywall}{err_preview}"
        )

    used_demo = False
    if not raw_articles:
        if args.demo_if_blocked:
            logger.warning("All live sources returned 0 articles; using curated demo fallback (--demo-if-blocked).")
            raw_articles = build_demo_articles()
            used_demo = True
        else:
            logger.warning("No live articles fetched (use --demo-if-blocked for fallback demo pack).")

    out_dir = Path(args.out)
    sample_out = Path(args.sample_out) if args.sample_out else None

    translator = TranslatorService(enabled=not args.no_translate)
    try:
        dict_lookup = DictionaryLookup()
        print(
            "\n=== Loaded Offline Dictionaries ===\n"
            f"  cedict={len(dict_lookup._cedict)} jmdict={len(dict_lookup._jmdict)} "
            f"hsk30={len(dict_lookup._hsk30)} jlpt={len(dict_lookup._jlpt)}"
        )
        packager = Packager(dict_lookup=dict_lookup, translator=translator)
        pack = packager.build_pack(
            raw_articles=raw_articles,
            pack_date=args.date.strip() or None,
            backfill_vocab_limit=3000 if not args.no_translate else 0,
        )
        pack_path, manifest_path = write_pack_and_manifest(
            pack=pack,
            out_dir=out_dir,
            sample_out=sample_out,
        )
        enrich_stats = None
        if not args.no_enrich and not args.no_translate:
            backlog_path = Path(args.vocab_backlog) if args.vocab_backlog.strip() else None
            enrich_stats = enrich_vocab_daily(
                feed_dir=out_dir,
                dict_lookup=dict_lookup,
                vi_translator=translator,
                backlog_path=backlog_path,
                max_vi_lookups=max(0, args.enrich_vi_quota),
                max_en_lookups=max(0, args.enrich_en_quota),
                pack_date=args.date.strip() or None,
            )
    finally:
        translator.close()

    print("\n=== Output Summary ===")
    print(f"  Pack ID      : {pack['pack_id']}")
    print(f"  Articles     : {len(pack['articles'])} (demo_fallback={used_demo})")
    print(f"  Vocab entries: {len(pack['vocab'])}")
    print(f"  Pack gzip    : {pack_path} ({pack_path.stat().st_size} bytes)")
    print(f"  Manifest     : {manifest_path}")
    if sample_out:
        print(f"  Sample JSON  : {sample_out}")
    if enrich_stats is not None:
        print("\n=== Daily Vocab Enrichment ===")
        print(f"  Scanned missing     : {enrich_stats['scanned_missing']}")
        print(f"  Offline dict filled : {enrich_stats['offline_filled']}")
        print(f"  VI filled           : {enrich_stats['vi_filled']}")
        print(f"  EN filled           : {enrich_stats['en_filled']}")
        print(f"  Remaining missing VI: {enrich_stats['remaining_missing_vi']}")
        print(f"  Remaining missing EN: {enrich_stats['remaining_missing_en']}")
        print(f"  Total in patch      : {enrich_stats['total_in_patch']}")
        print(f"  Patch path          : {enrich_stats['pack_path']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

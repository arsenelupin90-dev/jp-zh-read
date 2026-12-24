"""CLI tool to extract offline ebooks (.mobi/.azw3/.epub/.txt/.docx) into .book.json.gz packs."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import logging
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.src.books.extractor import ExtractedBook, extract_book
from pipeline.src.dictionaries.builder import DICT_CACHE_DIR, build_all_dictionaries
from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.models import (
    SCHEMA_VERSION,
    RawArticle,
    validate_book_pack,
    validate_books_manifest,
)
from pipeline.src.nlp.ja_analyzer import JapaneseAnalyzer
from pipeline.src.nlp.sentence_analyzer import analyze_sentence_offline
from pipeline.src.nlp.zh_analyzer import ChineseAnalyzer
from pipeline.src.packager import Packager
from pipeline.src.translator import TranslatorService

logger = logging.getLogger("pack_book")

SUPPORTED_BOOK_EXTS = {".mobi", ".azw3", ".azw", ".prc", ".epub", ".txt", ".docx"}
REQUIRED_DICTS = ("cedict.json", "jmdict.json", "hsk30.json", "jlpt.json")


def ensure_dictionaries(skip_auto_build: bool = False) -> None:
    missing = [name for name in REQUIRED_DICTS if not (DICT_CACHE_DIR / name).exists()]
    if not missing:
        return
    if skip_auto_build:
        logger.warning("Missing dictionary caches (%s); level coverage will be limited.", ", ".join(missing))
        return
    logger.info("Missing offline dictionary caches (%s); auto-building...", ", ".join(missing))
    build_all_dictionaries()


def make_book_id(title: str, author: str, language: str) -> str:
    key = f"{title.strip().lower()}|{author.strip().lower()}|{language}"
    digest = hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]
    return f"book_{digest}"


def make_book_slug(title: str, book_id: str) -> str:
    norm = unicodedata.normalize("NFKD", title or "").encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", norm.lower()).strip("-")
    slug = slug[:48].strip("-")
    if not slug:
        return book_id
    return f"{slug}-{book_id[-6:]}"


def build_book_pack(
    extracted: ExtractedBook,
    packager: Packager,
    translator: Optional[TranslatorService] = None,
    analyze: bool = True,
    translate_clauses: bool = False,
    max_chapters: Optional[int] = None,
    backfill_vocab_limit: int = 3000,
) -> Dict[str, Any]:
    """Convert an ExtractedBook into a validated BookPack dict."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    book_id = make_book_id(extracted.title, extracted.author, extracted.language)

    chapters_in = extracted.chapters
    if max_chapters is not None and max_chapters > 0:
        chapters_in = chapters_in[:max_chapters]

    vocab: Dict[str, Dict[str, Any]] = {}
    chapters_out: List[Dict[str, Any]] = []

    for idx, ch in enumerate(chapters_in, start=1):
        ch_url = f"book://{book_id}/chapter/{idx}"
        raw = RawArticle(
            source_id="book",
            source_name=extracted.title,
            language=extracted.language,
            script=extracted.script,
            url=ch_url,
            published_at=now_iso,
            title=ch.title,
            paragraphs=ch.paragraphs,
        )
        art = packager.process_article(raw, vocab)
        art["id"] = f"{book_id}_ch_{idx:03d}"
        art["book_id"] = book_id
        art["chapter_index"] = idx

        if analyze:
            for para in art["paragraphs"]:
                for sent in para["sentences"]:
                    sent["analysis"] = analyze_sentence_offline(
                        sentence_text=sent["text"],
                        tokens=sent["tokens"],
                        language=extracted.language,
                        translation_vi=sent.get("translation_vi", ""),
                        translator=translator if (translate_clauses and translator is not None) else None,
                        translate_clauses=bool(translate_clauses and translator is not None),
                        script=extracted.script,
                    )
        chapters_out.append(art)

    if translator is not None and translator.enabled and backfill_vocab_limit > 0:
        filled = translator.backfill_vocab_vi(vocab, max_new_lookups=backfill_vocab_limit)
        logger.info("Backfilled Vietnamese meanings for %d vocab entries (%s)", filled, extracted.title)

    book_meta = {
        "id": book_id,
        "title": extracted.title,
        "author": extracted.author,
        "language": extracted.language,
        "script": extracted.script,
        "description": extracted.description,
        "chapter_count": len(chapters_out),
        "created_at": now_iso,
    }
    pack = {
        "schema_version": SCHEMA_VERSION,
        "pack_type": "book",
        "generated_at": now_iso,
        "book": book_meta,
        "chapters": chapters_out,
        "vocab": vocab,
    }
    validate_book_pack(pack)
    return pack


def write_book_pack_and_manifest(pack: Dict[str, Any], out_dir: Path) -> Tuple[Path, Path]:
    """Write <slug>.book.json.gz and merge entry into books_manifest.json."""
    validate_book_pack(pack)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    book = pack["book"]
    slug = make_book_slug(book["title"], book["id"])
    filename = f"{slug}.book.json.gz"
    pack_path = out_dir / filename

    json_bytes = json.dumps(pack, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(json_bytes, compresslevel=6)
    pack_path.write_bytes(gz_bytes)

    sha256_hex = hashlib.sha256(gz_bytes).hexdigest()
    new_entry = {
        "id": book["id"],
        "title": book["title"],
        "author": book["author"],
        "language": book["language"],
        "script": book["script"],
        "chapter_count": book["chapter_count"],
        "url": filename,
        "sha256": sha256_hex,
        "size_bytes": len(gz_bytes),
    }

    manifest_path = out_dir / "books_manifest.json"
    existing_books: List[Dict[str, Any]] = []
    if manifest_path.exists():
        try:
            old_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            existing_books = [
                b for b in old_manifest.get("books", []) if b.get("id") != book["id"]
            ]
        except Exception as exc:
            logger.warning("Could not read existing books_manifest.json (%s); recreating.", exc)

    merged_books = [new_entry] + existing_books
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "books": merged_books,
    }
    validate_books_manifest(manifest)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return pack_path, manifest_path


def _collect_input_files(input_path: Path) -> List[Path]:
    if input_path.is_file():
        return [input_path]
    if input_path.is_dir():
        files = [
            p for p in sorted(input_path.iterdir())
            if p.is_file() and p.suffix.lower() in SUPPORTED_BOOK_EXTS
        ]
        return files
    raise FileNotFoundError(f"Không tìm thấy đường dẫn đầu vào: {input_path}")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract offline ebooks (.mobi/.azw3/.epub/.txt/.docx) into JP/ZH Reader BookPacks."
    )
    parser.add_argument("--input", required=True, type=str, help="Path to an ebook file or directory of ebooks.")
    parser.add_argument("--out", type=str, default="pipeline/books_out", help="Output directory (default: pipeline/books_out).")
    parser.add_argument(
        "--lang",
        choices=("auto", "ja", "zh-Hans", "zh-Hant"),
        default="auto",
        help="Language/script override (default: auto).",
    )
    parser.add_argument("--title", type=str, default=None, help="Override book title (single file mode).")
    parser.add_argument("--author", type=str, default=None, help="Override book author (single file mode).")
    parser.add_argument("--no-translate", action="store_true", help="Disable online translation (use cache only).")
    parser.add_argument(
        "--translate-clauses",
        action="store_true",
        help="Translate individual sentence clauses via cached translator (default: False).",
    )
    parser.add_argument("--max-chapters", type=int, default=None, help="Limit number of chapters to pack.")
    parser.add_argument("--no-analyze", action="store_true", help="Disable offline sentence grammar/clause analysis.")
    parser.add_argument("--verbose", action="store_true", help="Enable debug logging.")
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    input_path = Path(args.input)
    files = _collect_input_files(input_path)
    if not files:
        logger.error("Không tìm thấy file sách hỗ trợ nào trong: %s", input_path)
        return 2

    ensure_dictionaries()

    out_dir = Path(args.out)
    translator = TranslatorService(enabled=not args.no_translate)
    try:
        dict_lookup = DictionaryLookup()
        ja_analyzer = JapaneseAnalyzer()
        zh_analyzer = ChineseAnalyzer()
        packager = Packager(
            dict_lookup=dict_lookup,
            translator=translator,
            ja_analyzer=ja_analyzer,
            zh_analyzer=zh_analyzer,
        )

        for file_path in files:
            print(f"\n[*] Extracting: {file_path}")
            extracted = extract_book(
                file_path=file_path,
                lang_override=args.lang,
                title_override=args.title if len(files) == 1 else None,
                author_override=args.author if len(files) == 1 else None,
            )
            print(
                f"    Title={extracted.title!r} | Author={extracted.author!r} | "
                f"Script={extracted.script} | Chapters={len(extracted.chapters)}"
            )
            pack = build_book_pack(
                extracted=extracted,
                packager=packager,
                translator=translator,
                analyze=not args.no_analyze,
                translate_clauses=bool(args.translate_clauses),
                max_chapters=args.max_chapters,
                backfill_vocab_limit=3000 if not args.no_translate else 0,
            )
            pack_path, manifest_path = write_book_pack_and_manifest(pack, out_dir=out_dir)
            print(
                f"    [OK] {pack_path} ({pack_path.stat().st_size:,} bytes) | "
                f"Chapters={len(pack['chapters'])} | Vocab={len(pack['vocab'])}"
            )
            print(f"    [OK] Updated manifest: {manifest_path}")
    finally:
        translator.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

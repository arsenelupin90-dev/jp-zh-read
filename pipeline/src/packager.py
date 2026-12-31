"""Content pack builder, gzip packager, and manifest generator."""
from __future__ import annotations

import gzip
import hashlib
import json
import logging
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.src.dictionaries.lookup import DictionaryLookup
from pipeline.src.models import (
    SCHEMA_VERSION,
    RawArticle,
    validate_content_pack,
    validate_manifest,
)
from pipeline.src.nlp.de_analyzer import GermanAnalyzer
from pipeline.src.nlp.ja_analyzer import JapaneseAnalyzer
from pipeline.src.nlp.zh_analyzer import ChineseAnalyzer
from pipeline.src.translator import TranslatorService

logger = logging.getLogger(__name__)

VOCAB_ENRICHMENT_PACK_ID = "pack_vocab_enrichment"
ZH_LEVEL_ORDER = ("HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "HSK7-9")
JA_LEVEL_ORDER = ("N5", "N4", "N3", "N2", "N1")
DE_LEVEL_ORDER = ("A1", "A2", "B1", "B2", "C1", "C2")

_DIGIT_RE = re.compile(r"[0-9０-９]")
_CJK_KANA_RE = re.compile(r"[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")
_DE_LETTER_RE = re.compile(r"[A-Za-zÄÖÜäöüß]")
_EXCLUDED_UNLEVELED_POS = frozenset({
    "proper_noun",
    "name",
    "place",
    "org",
    "number",
    "foreign",
    "symbol",
    "punct",
})


def should_exclude_from_vocab(
    lemma: str,
    surface: str,
    pos: str,
    level: Optional[str],
    language: Optional[str] = None,
) -> bool:
    """Exclude digits/numbers, junk/URLs/emails, non-CJK tokens (for JA/ZH), and non-leveled proper nouns/symbols."""
    lem = lemma or ""
    surf = surface or ""
    if _DIGIT_RE.search(lem) or _DIGIT_RE.search(surf):
        return True
    if language == "de":
        if not _DE_LETTER_RE.search(lem) or not _DE_LETTER_RE.search(surf):
            return True
        low_s = surf.lower()
        if "://" in low_s or low_s.startswith("www.") or ("@" in low_s and "." in low_s):
            return True
    else:
        if not _CJK_KANA_RE.search(lem) or not _CJK_KANA_RE.search(surf):
            return True
    if level is None and (pos or "") in _EXCLUDED_UNLEVELED_POS:
        return True
    return False


def sha1_of_url(url: str) -> str:
    return hashlib.sha1((url or "").encode("utf-8")).hexdigest()


def compute_level_summary(
    counts: Dict[str, int] | Counter,
    language: Optional[str] = None,
) -> Dict[str, Any]:
    if not counts:
        return {"dominant": None, "total_leveled": 0, "counts": {}, "percentages": {}}

    positive = {k: int(v) for k, v in counts.items() if v and int(v) > 0}
    if not positive:
        return {"dominant": None, "total_leveled": 0, "counts": {}, "percentages": {}}

    if language == "ja" or any(k.startswith("N") for k in positive):
        canonical = JA_LEVEL_ORDER
    elif language == "de" or any(k in DE_LEVEL_ORDER for k in positive):
        canonical = DE_LEVEL_ORDER
    else:
        canonical = ZH_LEVEL_ORDER

    rank: Dict[str, int] = {lvl: idx for idx, lvl in enumerate(canonical)}
    ordered_keys = [lvl for lvl in canonical if lvl in positive]
    extra_keys = sorted(k for k in positive if k not in rank)
    for idx, k in enumerate(extra_keys, start=len(canonical)):
        rank[k] = idx
    ordered_keys.extend(extra_keys)

    ordered_counts = {lvl: positive[lvl] for lvl in ordered_keys}
    total_leveled = sum(ordered_counts.values())
    percentages = {
        lvl: round((cnt / total_leveled) * 100.0, 1)
        for lvl, cnt in ordered_counts.items()
    }
    # Highest percentage wins; tie-breaker favors higher/harder level (larger rank index)
    dominant = max(
        ordered_keys,
        key=lambda lvl: (percentages[lvl], ordered_counts[lvl], rank[lvl]),
    )
    return {
        "dominant": dominant,
        "total_leveled": total_leveled,
        "counts": ordered_counts,
        "percentages": percentages,
    }


def build_demo_articles() -> List[RawArticle]:
    """Fallback curated demo articles (ONLY used when --demo-if-blocked is set and live sources fail)."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return [
        RawArticle(
            source_id="asahi",
            source_name="朝日新聞",
            language="ja",
            script="ja",
            url="https://www.asahi.com/demo/economy-ai-2026",
            published_at=now_iso,
            title="日本政府、環境技術と企業投資の拡大計画を発表",
            paragraphs=[
                "日本政府は今日、国際会議で新しい環境技術の研究開発計画を発表した。企業による投資を拡大し、経済の安定した成長を目指す方針だ。",
                "専門家によると、エネルギー対策は今後の社会にとって最も重要な課題の一つであり、学校や大学での教育と国際協力が必要だという。",
            ],
        ),
        RawArticle(
            source_id="thepaper",
            source_name="澎湃新闻",
            language="zh",
            script="zh-Hans",
            url="https://www.thepaper.cn/demo/ai-economy-2026",
            published_at=now_iso,
            title="人工智能推动企业创新与经济稳定增长",
            paragraphs=[
                "目前，全球经济面对多重挑战，但人工智能和半导体产业的企业投资持续增加。专家表示，新技术将显著提高生产效率。",
                "政府宣布将继续支持绿色能源和数字网络建设，通过国际合作改善市场环境，实现可持续发展的目标。",
            ],
        ),
        RawArticle(
            source_id="udn",
            source_name="聯合報",
            language="zh",
            script="zh-Hant",
            url="https://udn.com/demo/taiwan-tech-2026",
            published_at=now_iso,
            title="台灣企業加速投資人工智能與綠色能源",
            paragraphs=[
                "根據最新調查，台灣科技產業今年持續增加研發投資，希望在全球供應鏈中保持重要地位。專家指出，氣候變化對市場帶來新挑戰。",
                "政府強調，未來將透過政策改革與國際合作推動創新，改善社會經濟環境並創造更多發展機會。",
            ],
        ),
    ]


class Packager:
    """Transforms RawArticle objects into a validated ContentPack + .json.gz + manifest.json."""

    def __init__(
        self,
        dict_lookup: Optional[DictionaryLookup] = None,
        translator: Optional[TranslatorService] = None,
        ja_analyzer: Optional[JapaneseAnalyzer] = None,
        zh_analyzer: Optional[ChineseAnalyzer] = None,
        de_analyzer: Optional[GermanAnalyzer] = None,
    ) -> None:
        self.dict_lookup = dict_lookup or DictionaryLookup()
        self.translator = translator
        self.ja_analyzer = ja_analyzer or JapaneseAnalyzer()
        self.zh_analyzer = zh_analyzer or ChineseAnalyzer()
        self.de_analyzer = de_analyzer or GermanAnalyzer()

    def process_article(
        self,
        raw: RawArticle,
        vocab: Dict[str, Dict[str, Any]],
        translate_paragraphs: bool = True,
        translate_sentences: bool = True,
    ) -> Dict[str, Any]:
        """Run NLP, dictionary lookup, Hán-Việt, and Vietnamese translation on one article."""
        seen_vocab_levels: Dict[str, str] = {}
        lang_src = raw.script  # "ja" | "zh-Hans" | "zh-Hant" | "de"

        # Split all paragraphs into sentences first so we can batch-translate cleanly
        para_sentences: List[List[str]] = []
        all_texts_to_translate: List[str] = [raw.title]
        for ptext in raw.paragraphs:
            if raw.language == "ja":
                sents = self.ja_analyzer.split_sentences(ptext)
            elif raw.language == "de":
                sents = self.de_analyzer.split_sentences(ptext)
            else:
                sents = self.zh_analyzer.split_sentences(ptext)
            para_sentences.append(sents)
            if translate_paragraphs:
                all_texts_to_translate.append(ptext)
            if translate_sentences:
                all_texts_to_translate.extend(sents)

        tr_map: Dict[str, str] = {}
        if self.translator is not None and (translate_paragraphs or translate_sentences):
            tr_map = self.translator.translate_batch(all_texts_to_translate, src_lang=lang_src)

        title_vi = tr_map.get(raw.title.strip(), "") if (self.translator is not None and (translate_paragraphs or translate_sentences)) else ""
        paragraphs_out: List[Dict[str, Any]] = []

        for p_idx, (ptext, sents) in enumerate(zip(raw.paragraphs, para_sentences)):
            sents_out: List[Dict[str, Any]] = []
            for s_idx, stext in enumerate(sents):
                tokens_out: List[Dict[str, Any]] = []
                if raw.language == "ja":
                    analyzed = self.ja_analyzer.tokenize(stext)
                    for tok in analyzed:
                        if tok.is_punct:
                            tokens_out.append({
                                "s": tok.surface,
                                "l": tok.lemma,
                                "r": "",
                                "p": True,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        vid = f"ja:{tok.lemma}"
                        if vid in vocab:
                            entry = vocab[vid]
                        else:
                            entry = self.dict_lookup.lookup_ja(
                                lemma=tok.lemma,
                                surface=tok.surface,
                                default_reading=tok.reading,
                                default_pos=tok.pos,
                            )
                        lvl = entry.get("level")
                        pos_for_check = tok.pos if tok.pos in _EXCLUDED_UNLEVELED_POS else (entry.get("pos") or tok.pos)
                        if should_exclude_from_vocab(tok.lemma, tok.surface, pos_for_check, lvl) or should_exclude_from_vocab(
                            tok.lemma, tok.surface, entry.get("pos") or "", lvl
                        ):
                            tokens_out.append({
                                "s": tok.surface,
                                "l": tok.lemma,
                                "r": tok.reading or entry.get("reading", ""),
                                "p": False,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        if vid not in vocab:
                            vocab[vid] = entry
                        if lvl and vid not in seen_vocab_levels:
                            seen_vocab_levels[vid] = lvl
                        tokens_out.append({
                            "s": tok.surface,
                            "l": tok.lemma,
                            "r": tok.reading or entry.get("reading", ""),
                            "p": False,
                            "lvl": lvl,
                            "vid": vid,
                        })
                elif raw.language == "de":
                    analyzed_de = self.de_analyzer.tokenize(stext)
                    for tok in analyzed_de:
                        if tok.is_punct:
                            tokens_out.append({
                                "s": tok.surface,
                                "l": tok.lemma,
                                "r": "",
                                "p": True,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        entry = self.dict_lookup.lookup_de(tok.lemma, default_pos=tok.pos)
                        canonical_lemma = entry["lemma"]
                        vid = f"de:{canonical_lemma}"
                        if vid in vocab:
                            entry = vocab[vid]
                        lvl = entry.get("level")
                        pos_for_check = tok.pos if tok.pos in _EXCLUDED_UNLEVELED_POS else (entry.get("pos") or tok.pos)
                        if should_exclude_from_vocab(canonical_lemma, tok.surface, pos_for_check, lvl, language="de") or should_exclude_from_vocab(
                            canonical_lemma, tok.surface, entry.get("pos") or "", lvl, language="de"
                        ):
                            tokens_out.append({
                                "s": tok.surface,
                                "l": canonical_lemma,
                                "r": "",
                                "p": False,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        if vid not in vocab:
                            vocab[vid] = entry
                        if lvl and vid not in seen_vocab_levels:
                            seen_vocab_levels[vid] = lvl
                        tokens_out.append({
                            "s": tok.surface,
                            "l": canonical_lemma,
                            "r": "",
                            "p": False,
                            "lvl": lvl,
                            "vid": vid,
                        })
                else:
                    analyzed_zh = self.zh_analyzer.tokenize(stext, script=raw.script)
                    for tok in analyzed_zh:
                        if tok.is_punct:
                            tokens_out.append({
                                "s": tok.surface,
                                "l": tok.simplified,
                                "r": "",
                                "p": True,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        # Canonical vocab key uses Simplified so zh-Hans and zh-Hant share entries
                        vid = f"zh:{tok.simplified}"
                        if vid in vocab:
                            entry = vocab[vid]
                        else:
                            entry = self.dict_lookup.lookup_zh(
                                simplified=tok.simplified,
                                traditional=tok.traditional,
                                reading=tok.reading,
                                default_pos=tok.pos,
                            )
                        lvl = entry.get("level")
                        pos_for_check = tok.pos if tok.pos in _EXCLUDED_UNLEVELED_POS else (entry.get("pos") or tok.pos)
                        if should_exclude_from_vocab(tok.simplified, tok.surface, pos_for_check, lvl) or should_exclude_from_vocab(
                            tok.simplified, tok.surface, entry.get("pos") or "", lvl
                        ):
                            tokens_out.append({
                                "s": tok.surface,
                                "l": tok.simplified,
                                "r": tok.reading or entry.get("reading", ""),
                                "p": False,
                                "lvl": None,
                                "vid": None,
                            })
                            continue
                        if vid not in vocab:
                            vocab[vid] = entry
                        if lvl and vid not in seen_vocab_levels:
                            seen_vocab_levels[vid] = lvl
                        tokens_out.append({
                            "s": tok.surface,
                            "l": tok.simplified,
                            "r": tok.reading or entry.get("reading", ""),
                            "p": False,
                            "lvl": lvl,
                            "vid": vid,
                        })

                sents_out.append({
                    "index": s_idx,
                    "text": stext,
                    "translation_vi": tr_map.get(stext.strip(), ""),
                    "tokens": tokens_out,
                })

            paragraphs_out.append({
                "index": p_idx,
                "text": ptext,
                "translation_vi": tr_map.get(ptext.strip(), ""),
                "sentences": sents_out,
            })

        return {
            "id": sha1_of_url(raw.url),
            "source_id": raw.source_id,
            "source_name": raw.source_name,
            "language": raw.language,
            "script": raw.script,
            "url": raw.url,
            "published_at": raw.published_at,
            "title": raw.title,
            "title_vi": title_vi,
            "level_summary": compute_level_summary(
                Counter(seen_vocab_levels.values()),
                language=raw.language,
            ),
            "paragraphs": paragraphs_out,
        }

    def build_pack(
        self,
        raw_articles: List[RawArticle],
        pack_date: Optional[str] = None,
        backfill_vocab_limit: int = 3000,
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        date_str = pack_date or now.strftime("%Y-%m-%d")
        pack_id = f"pack_{date_str}"
        generated_at = now.strftime("%Y-%m-%dT%H:%M:%SZ")

        # Deduplicate articles by sha1(url)
        seen_ids = set()
        deduped: List[RawArticle] = []
        for art in raw_articles:
            aid = sha1_of_url(art.url)
            if aid in seen_ids:
                continue
            seen_ids.add(aid)
            deduped.append(art)

        vocab: Dict[str, Dict[str, Any]] = {}
        articles_out: List[Dict[str, Any]] = []
        for art in deduped:
            articles_out.append(self.process_article(art, vocab))

        if self.translator is not None and self.translator.enabled and backfill_vocab_limit > 0:
            filled = self.translator.backfill_vocab_vi(vocab, max_new_lookups=backfill_vocab_limit)
            logger.info("Backfilled Vietnamese meanings for %d vocab entries", filled)

        pack = {
            "schema_version": SCHEMA_VERSION,
            "pack_id": pack_id,
            "generated_at": generated_at,
            "articles": articles_out,
            "vocab": vocab,
        }
        validate_content_pack(pack)
        return pack


def write_pack_and_manifest(
    pack: Dict[str, Any],
    out_dir: Path,
    sample_out: Optional[Path] = None,
    max_packs_in_manifest: int = 30,
    pack_date: Optional[str] = None,
) -> Tuple[Path, Path]:
    """Write gzipped pack, update manifest.json, and optionally save uncompressed sample_pack.json.

    The cumulative enrichment pack (`pack_vocab_enrichment`) is pinned outside the
    `max_packs_in_manifest` slice so daily news packs never evict it.
    """
    out_dir = Path(out_dir)
    packs_dir = out_dir / "packs"
    packs_dir.mkdir(parents=True, exist_ok=True)

    pack_id = pack["pack_id"]
    if pack_date:
        date_str = pack_date
    elif pack_id == VOCAB_ENRICHMENT_PACK_ID:
        date_str = (pack.get("generated_at") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]
    else:
        date_str = pack_id.replace("pack_", "")
    pack_filename = f"{pack_id}.json.gz"
    pack_rel_url = f"packs/{pack_filename}"
    pack_path = packs_dir / pack_filename

    json_bytes = json.dumps(pack, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(json_bytes, compresslevel=6)
    pack_path.write_bytes(gz_bytes)

    sha256_hex = hashlib.sha256(gz_bytes).hexdigest()
    languages = sorted({a["script"] for a in pack["articles"]})

    new_entry = {
        "id": pack_id,
        "date": date_str,
        "url": pack_rel_url,
        "sha256": sha256_hex,
        "article_count": len(pack["articles"]),
        "size_bytes": len(gz_bytes),
        "languages": languages,
    }

    manifest_path = out_dir / "manifest.json"
    existing_news_packs: List[Dict[str, Any]] = []
    pinned_enrichment: Optional[Dict[str, Any]] = new_entry if pack_id == VOCAB_ENRICHMENT_PACK_ID else None
    if manifest_path.exists():
        try:
            old_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            for p in old_manifest.get("packs", []):
                pid = p.get("id")
                if pid == pack_id:
                    continue
                if pid == VOCAB_ENRICHMENT_PACK_ID:
                    pinned_enrichment = p
                else:
                    existing_news_packs.append(p)
        except Exception as exc:
            logger.warning("Could not read existing manifest.json (%s); recreating", exc)

    if pack_id != VOCAB_ENRICHMENT_PACK_ID:
        existing_news_packs.insert(0, new_entry)
    existing_news_packs.sort(key=lambda p: p.get("date", ""), reverse=True)
    capped_news_packs = existing_news_packs[:max_packs_in_manifest]
    merged_packs = ([pinned_enrichment] if pinned_enrichment is not None else []) + capped_news_packs

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "packs": merged_packs,
    }
    validate_manifest(manifest)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    if sample_out is not None:
        sample_out = Path(sample_out)
        sample_out.parent.mkdir(parents=True, exist_ok=True)
        sample_out.write_text(json.dumps(pack, ensure_ascii=False, indent=2), encoding="utf-8")

    return pack_path, manifest_path


def rebuild_manifest_from_packs(
    out_dir: Path,
    max_packs_in_manifest: int = 30,
) -> Path:
    """Rebuild manifest.json deterministically from all packs/pack_*.json.gz files."""
    out_dir = Path(out_dir)
    packs_dir = out_dir / "packs"
    manifest_path = out_dir / "manifest.json"

    existing_dates: Dict[str, str] = {}
    if manifest_path.exists():
        try:
            old_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            for p in old_manifest.get("packs", []):
                pid = p.get("id")
                pdate = p.get("date")
                if pid and pdate:
                    existing_dates[str(pid)] = str(pdate)
        except Exception as exc:
            logger.warning("Could not read existing manifest.json (%s); rebuilding dates from packs.", exc)

    pinned_enrichment: Optional[Dict[str, Any]] = None
    news_entries: List[Dict[str, Any]] = []

    if packs_dir.exists():
        for pack_path in sorted(packs_dir.glob("pack_*.json.gz")):
            gz_bytes = pack_path.read_bytes()
            data = json.loads(gzip.decompress(gz_bytes).decode("utf-8"))
            pack_id = str(data.get("pack_id") or pack_path.name.replace(".json.gz", ""))
            articles = data.get("articles") or []
            if pack_id == VOCAB_ENRICHMENT_PACK_ID:
                date_str = existing_dates.get(pack_id) or (
                    data.get("generated_at") or datetime.now(timezone.utc).strftime("%Y-%m-%d")
                )[:10]
            else:
                date_str = pack_id.replace("pack_", "")

            entry = {
                "id": pack_id,
                "date": date_str,
                "url": f"packs/{pack_path.name}",
                "sha256": hashlib.sha256(gz_bytes).hexdigest(),
                "article_count": len(articles),
                "size_bytes": len(gz_bytes),
                "languages": sorted({a["script"] for a in articles if isinstance(a, dict) and a.get("script")}),
            }
            if pack_id == VOCAB_ENRICHMENT_PACK_ID:
                pinned_enrichment = entry
            else:
                news_entries.append(entry)

    news_entries.sort(key=lambda p: p.get("date", ""), reverse=True)
    capped_news = news_entries[:max_packs_in_manifest]
    merged_packs = ([pinned_enrichment] if pinned_enrichment is not None else []) + capped_news

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "packs": merged_packs,
    }
    validate_manifest(manifest)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest_path

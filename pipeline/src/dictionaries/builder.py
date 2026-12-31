"""Offline dictionary builder (CC-CEDICT, JMdict, JLPT N5-N1, HSK 3.0, Hán-Việt).

Downloads open-source datasets into pipeline/cache/dictionaries/ when `--build-dict` is used.
Gracefully skips any mirror that fails so the pipeline always runs offline without crashing.
"""
from __future__ import annotations

import gzip
import io
import json
import logging
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests

logger = logging.getLogger(__name__)

DICT_CACHE_DIR = Path(__file__).resolve().parents[2] / "cache" / "dictionaries"

# Public open-source dictionary mirrors (best-effort; graceful offline fallback)
CEDICT_URLS = [
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
]
JMDICT_URLS = [
    "http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz",
]
HSK30_URLS = [
    "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.json",
]
JLPT_URLS = [
    "https://raw.githubusercontent.com/elzup/jlpt-word-list/master/out/all.csv",
]
DE_DICT_URLS = [
    "https://raw.githubusercontent.com/freedict/fd-dictionaries/master/deu-eng/deu-eng.tei",
]
DE_CEFR_URLS = [
    "https://raw.githubusercontent.com/vbvss199/Language-Learning-decks/main/German/german_cefr.json",
]

_CEDICT_LINE_RE = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/$")


def _download_bytes(url: str, timeout: int = 30) -> Optional[bytes]:
    try:
        logger.info("Downloading %s ...", url)
        resp = requests.get(
            url,
            timeout=timeout,
            headers={"User-Agent": "Mozilla/5.0 (compatible; LangNewsPipeline/1.0)"},
        )
        resp.raise_for_status()
        return resp.content
    except Exception as exc:
        logger.warning("Failed to download %s: %s", url, exc)
        return None


def _parse_cedict_gz(data: bytes) -> Dict[str, Dict[str, Any]]:
    """Parse CC-CEDICT gzipped text into simplified-keyed dict."""
    text = gzip.decompress(data).decode("utf-8", errors="ignore")
    entries: Dict[str, Dict[str, Any]] = {}
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        m = _CEDICT_LINE_RE.match(line.strip())
        if not m:
            continue
        trad, simp, _pinyin, glosses_raw = m.groups()
        meanings_en = [g.strip() for g in glosses_raw.split("/") if g.strip()][:5]
        # Skip pure variant / surname cross-refs if we already have an entry
        if simp in entries:
            if len(entries[simp]["meanings_en"]) < 3:
                for g in meanings_en:
                    if g not in entries[simp]["meanings_en"]:
                        entries[simp]["meanings_en"].append(g)
            continue
        entries[simp] = {
            "simplified": simp,
            "traditional": trad,
            "meanings_en": meanings_en,
        }
    return entries


def _parse_jmdict_gz(data: bytes) -> Dict[str, Dict[str, Any]]:
    """Parse JMdict_e.gz XML into lemma-keyed dict with English glosses, reading, and POS."""
    raw_xml = gzip.decompress(data)
    root = ET.fromstring(raw_xml)
    entries: Dict[str, Dict[str, Any]] = {}
    for entry in root.findall("entry"):
        k_eles = [ke.findtext("keb") for ke in entry.findall("k_ele") if ke.findtext("keb")]
        r_eles = [re_el.findtext("reb") for re_el in entry.findall("r_ele") if re_el.findtext("reb")]
        if not r_eles:
            continue
        reading = r_eles[0]
        meanings_en: List[str] = []
        pos_list: List[str] = []
        for sense in entry.findall("sense"):
            if not pos_list:
                for p in sense.findall("pos"):
                    if p.text:
                        pos_list.append(p.text)
            for g in sense.findall("gloss"):
                if g.text and g.text not in meanings_en:
                    meanings_en.append(g.text)
                if len(meanings_en) >= 5:
                    break
            if len(meanings_en) >= 5:
                break
        if not meanings_en:
            continue
        pos = _normalize_jmdict_pos(pos_list[0] if pos_list else "")
        keys = k_eles[:2] if k_eles else [reading]
        for key in keys:
            if key not in entries:
                entries[key] = {
                    "reading": reading,
                    "pos": pos,
                    "meanings_en": meanings_en[:4],
                }
    return entries


def _normalize_jmdict_pos(raw: str) -> str:
    low = (raw or "").lower()
    if "noun" in low:
        return "noun"
    if "verb" in low:
        return "verb"
    if "i-adjective" in low or "keiyoushi" in low:
        return "i-adj"
    if "na-adjective" in low or "adjectival noun" in low:
        return "na-adj"
    if "adverb" in low:
        return "adverb"
    if "expression" in low:
        return "expr"
    if "conjunction" in low:
        return "conjunction"
    return "other"


def _parse_hsk30_json(data: bytes) -> Dict[str, str]:
    """Parse drkameleon/complete-hsk-vocabulary complete.json into {simplified: 'HSK1'..'HSK7-9'}."""
    raw = json.loads(data.decode("utf-8", errors="ignore"))
    levels: Dict[str, str] = {}
    if not isinstance(raw, list):
        return levels
    for item in raw:
        simp = item.get("simplified")
        lvl_list = item.get("level") or []
        if not simp or not isinstance(lvl_list, list):
            continue
        mapped = None
        for tag in lvl_list:
            if isinstance(tag, str) and tag.startswith("new-"):
                num = tag.replace("new-", "").strip()
                if num in ("1", "2", "3", "4", "5", "6"):
                    mapped = f"HSK{num}"
                elif num == "7":
                    mapped = "HSK7-9"
                break
        if mapped:
            levels[simp] = mapped
    return levels


def _parse_jlpt_csv(data: bytes) -> Dict[str, str]:
    """Parse elzup/jlpt-word-list CSV (expression,reading,meaning,tags) into {lemma: 'N5'..'N1'}."""
    import csv

    text = data.decode("utf-8", errors="ignore")
    reader = csv.DictReader(io.StringIO(text))
    levels: Dict[str, str] = {}
    for row in reader:
        expr = (row.get("expression") or row.get("word") or "").strip()
        lvl = (row.get("level") or row.get("jlpt") or "").strip()
        if not lvl:
            tags = (row.get("tags") or "").strip()
            m = re.search(r"JLPT_([1-5])", tags)
            if m:
                lvl = f"N{m.group(1)}"
        if not expr or not lvl:
            continue
        # Handle "5" or "N5"
        if lvl in ("1", "2", "3", "4", "5"):
            lvl = f"N{lvl}"
        if lvl in ("N1", "N2", "N3", "N4", "N5"):
            # Keep easiest (highest number) level if duplicated
            if expr not in levels or int(lvl[1]) > int(levels[expr][1]):
                levels[expr] = lvl
    return levels


def _parse_de_dict_tei(data: bytes) -> Dict[str, Dict[str, Any]]:
    """Best-effort parser for FreeDict deu-eng TEI XML into {lemma: {pos, meanings_en}}."""
    entries: Dict[str, Dict[str, Any]] = {}
    root = ET.fromstring(data)
    ns = ""
    if root.tag.startswith("{"):
        ns = root.tag.split("}", 1)[0] + "}"
    for entry in root.iter(f"{ns}entry"):
        orth_el = entry.find(f".//{ns}form/{ns}orth")
        if orth_el is None or not orth_el.text:
            continue
        lemma = orth_el.text.strip()
        if not lemma:
            continue
        pos_el = entry.find(f".//{ns}gramGrp/{ns}pos")
        pos_raw = (pos_el.text or "").strip().lower() if pos_el is not None else ""
        if pos_raw in ("n", "noun"):
            pos = "noun"
        elif pos_raw in ("v", "verb"):
            pos = "verb"
        elif pos_raw in ("adj", "adjective"):
            pos = "adj"
        elif pos_raw in ("adv", "adverb"):
            pos = "adverb"
        elif pos_raw in ("prep", "preposition"):
            pos = "prep"
        elif pos_raw in ("conj", "conjunction"):
            pos = "conjunction"
        elif pos_raw in ("pron", "pronoun"):
            pos = "pronoun"
        else:
            pos = pos_raw or "other"
        glosses: List[str] = []
        for quote in entry.findall(f".//{ns}sense//{ns}cit[@type='trans']/{ns}quote"):
            if quote.text:
                g = quote.text.strip()
                if g and g not in glosses:
                    glosses.append(g)
                if len(glosses) >= 4:
                    break
        if not glosses:
            continue
        if lemma not in entries:
            entries[lemma] = {
                "pos": pos,
                "meanings_en": glosses,
                "meanings_vi": [],
            }
    return entries


def _parse_de_cefr_json(data: bytes) -> Dict[str, str]:
    """Best-effort parser for CEFR German word list JSON into {lemma: 'A1'..'C2'}."""
    raw = json.loads(data.decode("utf-8", errors="ignore"))
    valid_cefr = {"A1", "A2", "B1", "B2", "C1", "C2"}
    levels: Dict[str, str] = {}
    if isinstance(raw, dict):
        for k, v in raw.items():
            lvl = str(v).strip().upper()
            if lvl in valid_cefr:
                levels[str(k).strip()] = lvl
    elif isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            word = str(item.get("word") or item.get("lemma") or item.get("german") or "").strip()
            lvl = str(item.get("level") or item.get("cefr") or "").strip().upper()
            if word and lvl in valid_cefr:
                levels[word] = lvl
    return levels


def build_all_dictionaries(cache_dir: Optional[Path] = None) -> Dict[str, Any]:
    """Attempt to download and cache all offline dictionaries. Never raises on network failure."""
    target_dir = cache_dir or DICT_CACHE_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    summary: Dict[str, Any] = {}

    # 1. CC-CEDICT
    cedict_path = target_dir / "cedict.json"
    for url in CEDICT_URLS:
        raw = _download_bytes(url, timeout=45)
        if raw:
            try:
                parsed = _parse_cedict_gz(raw)
                cedict_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                summary["cedict"] = {"status": "ok", "entries": len(parsed), "path": str(cedict_path)}
                break
            except Exception as exc:
                logger.warning("Failed to parse CC-CEDICT: %s", exc)
    if "cedict" not in summary:
        summary["cedict"] = {"status": "skipped", "cached": cedict_path.exists()}

    # 2. JMdict
    jmdict_path = target_dir / "jmdict.json"
    for url in JMDICT_URLS:
        raw = _download_bytes(url, timeout=60)
        if raw:
            try:
                parsed = _parse_jmdict_gz(raw)
                jmdict_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                summary["jmdict"] = {"status": "ok", "entries": len(parsed), "path": str(jmdict_path)}
                break
            except Exception as exc:
                logger.warning("Failed to parse JMdict: %s", exc)
    if "jmdict" not in summary:
        summary["jmdict"] = {"status": "skipped", "cached": jmdict_path.exists()}

    # 3. HSK 3.0
    hsk_path = target_dir / "hsk30.json"
    for url in HSK30_URLS:
        raw = _download_bytes(url, timeout=30)
        if raw:
            try:
                parsed = _parse_hsk30_json(raw)
                hsk_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                summary["hsk30"] = {"status": "ok", "entries": len(parsed), "path": str(hsk_path)}
                break
            except Exception as exc:
                logger.warning("Failed to parse HSK 3.0: %s", exc)
    if "hsk30" not in summary:
        summary["hsk30"] = {"status": "skipped", "cached": hsk_path.exists()}

    # 4. JLPT
    jlpt_path = target_dir / "jlpt.json"
    for url in JLPT_URLS:
        raw = _download_bytes(url, timeout=30)
        if raw:
            try:
                parsed = _parse_jlpt_csv(raw)
                jlpt_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                summary["jlpt"] = {"status": "ok", "entries": len(parsed), "path": str(jlpt_path)}
                break
            except Exception as exc:
                logger.warning("Failed to parse JLPT CSV: %s", exc)
    if "jlpt" not in summary:
        summary["jlpt"] = {"status": "skipped", "cached": jlpt_path.exists()}

    # 5. German dictionary (best-effort; graceful offline fallback)
    de_dict_path = target_dir / "de_dict.json"
    for url in DE_DICT_URLS:
        raw = _download_bytes(url, timeout=30)
        if raw:
            try:
                parsed = _parse_de_dict_tei(raw)
                if parsed:
                    de_dict_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                    summary["de_dict"] = {"status": "ok", "entries": len(parsed), "path": str(de_dict_path)}
                    break
            except Exception as exc:
                logger.warning("Failed to parse German TEI dict: %s", exc)
    if "de_dict" not in summary:
        summary["de_dict"] = {"status": "skipped", "cached": de_dict_path.exists()}

    # 6. German CEFR levels (best-effort; graceful offline fallback)
    de_cefr_path = target_dir / "de_cefr.json"
    for url in DE_CEFR_URLS:
        raw = _download_bytes(url, timeout=30)
        if raw:
            try:
                parsed = _parse_de_cefr_json(raw)
                if parsed:
                    de_cefr_path.write_text(json.dumps(parsed, ensure_ascii=False), encoding="utf-8")
                    summary["de_cefr"] = {"status": "ok", "entries": len(parsed), "path": str(de_cefr_path)}
                    break
            except Exception as exc:
                logger.warning("Failed to parse German CEFR list: %s", exc)
    if "de_cefr" not in summary:
        summary["de_cefr"] = {"status": "skipped", "cached": de_cefr_path.exists()}

    logger.info("Dictionary build summary: %s", json.dumps(summary, ensure_ascii=False))
    return summary

"""HTTP news fetcher with per-source error isolation, RSS + listing discovery, and trafilatura fallback."""
from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import requests

from pipeline.src.models import RawArticle
from pipeline.src.scrapers.cleaner import (
    detect_paywall_or_truncation,
    extract_clean_article,
    is_noise_paragraph,
    make_soup,
    normalize_text,
)

logger = logging.getLogger(__name__)

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8,ja;q=0.8,en;q=0.6",
    "Cache-Control": "no-cache",
}


@dataclass
class SourceStatus:
    source_id: str
    source_name: str
    script: str
    status: str  # "ok" | "partial" | "blocked" | "error" | "no_articles"
    fetched: int = 0
    skipped_paywall: int = 0
    errors: List[str] = field(default_factory=list)


def load_sources_config(config_path: Optional[Path] = None) -> List[Dict[str, Any]]:
    if config_path is None:
        config_path = Path(__file__).resolve().parents[2] / "config" / "sources.json"
    with open(config_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return data.get("sources", [])


def _parse_iso_date(entry: Any) -> str:
    """Extract ISO-8601 UTC timestamp from a feedparser entry."""
    for attr in ("published_parsed", "updated_parsed"):
        ts = getattr(entry, attr, None)
        if ts:
            try:
                dt = datetime(*ts[:6], tzinfo=timezone.utc)
                return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            except Exception:
                pass
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _extract_article_date(html: str, fallback_iso: str) -> str:
    soup = make_soup(html)
    for sel, attr in (
        ("meta[property='article:published_time']", "content"),
        ("meta[name='publishdate']", "content"),
        ("meta[name='pubdate']", "content"),
        ("time[datetime]", "datetime"),
    ):
        node = soup.select_one(sel)
        if node and node.get(attr):
            val = node[attr].strip()
            try:
                # Handle trailing Z or timezone offsets
                val_norm = val.replace("Z", "+00:00")
                dt = datetime.fromisoformat(val_norm)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            except Exception:
                m = re.match(r"(\d{4}-\d{2}-\d{2})", val)
                if m:
                    return f"{m.group(1)}T00:00:00Z"
    return fallback_iso


class NewsFetcher:
    def __init__(self, timeout: int = 12, request_delay: float = 0.4):
        self.timeout = timeout
        self.request_delay = request_delay
        self.session = requests.Session()
        self.session.headers.update(DEFAULT_HEADERS)

    def _get(self, url: str, accept_language: Optional[str] = None) -> Tuple[Optional[str], Optional[str]]:
        headers = {}
        if accept_language:
            headers["Accept-Language"] = accept_language
        try:
            resp = self.session.get(url, timeout=self.timeout, headers=headers, allow_redirects=True)
            if resp.status_code in (401, 403, 429, 451):
                return None, f"HTTP {resp.status_code} ({url})"
            if resp.status_code >= 400:
                return None, f"HTTP {resp.status_code} ({url})"
            # Improve decoding for CJK sites that omit charset headers
            if not resp.encoding or resp.encoding.lower() in ("iso-8859-1", "latin-1"):
                apparent = resp.apparent_encoding
                if apparent:
                    resp.encoding = apparent
            text = resp.text
            # Simple anti-bot / Cloudflare challenge check
            lower_head = text[:2500].lower()
            if (
                "cf-browser-verification" in lower_head
                or "just a moment..." in lower_head
                or "enable javascript and cookies to continue" in lower_head
                or "captcha" in lower_head and len(text) < 6000
            ):
                return None, f"anti-bot challenge ({url})"
            return text, None
        except requests.RequestException as exc:
            return None, f"network error: {type(exc).__name__}: {exc}"

    def _discover_links(
        self,
        source: Dict[str, Any],
        max_candidates: int = 15,
    ) -> Tuple[List[Tuple[str, str, str]], List[str]]:
        """Discover (url, title_hint, published_iso) from RSS feeds then listing HTML."""
        candidates: List[Tuple[str, str, str]] = []
        seen_urls = set()
        errors: List[str] = []
        patterns = [re.compile(p) for p in source.get("article_url_patterns", [])]
        accept_lang = "ja,en;q=0.5" if source["language"] == "ja" else (
            "zh-TW,zh-Hant;q=0.9,zh;q=0.7" if source["script"] == "zh-Hant" else "zh-CN,zh;q=0.9,en;q=0.5"
        )

        # 1. RSS feeds
        try:
            import feedparser  # type: ignore
        except ImportError:
            feedparser = None

        for rss_url in source.get("rss_urls", []):
            if len(candidates) >= max_candidates:
                break
            xml_text, err = self._get(rss_url, accept_language=accept_lang)
            if err or not xml_text:
                if err:
                    errors.append(err)
                continue
            if feedparser is None:
                errors.append("feedparser not installed")
                break
            feed = feedparser.parse(xml_text)
            for entry in getattr(feed, "entries", []):
                link = (getattr(entry, "link", "") or "").strip()
                if not link or link in seen_urls:
                    continue
                if patterns and not any(p.search(link) for p in patterns):
                    continue
                seen_urls.add(link)
                title_hint = normalize_text(getattr(entry, "title", "") or "")
                pub_iso = _parse_iso_date(entry)
                candidates.append((link, title_hint, pub_iso))
                if len(candidates) >= max_candidates:
                    break

        # 2. HTML listing pages fallback
        if len(candidates) < max_candidates:
            now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            for list_url in source.get("listing_urls", []):
                if len(candidates) >= max_candidates:
                    break
                html, err = self._get(list_url, accept_language=accept_lang)
                if err or not html:
                    if err:
                        errors.append(err)
                    continue
                soup = make_soup(html)
                base_host = urlparse(list_url).netloc
                for a in soup.find_all("a", href=True):
                    href = urljoin(list_url, a["href"].strip())
                    parsed = urlparse(href)
                    if parsed.scheme not in ("http", "https"):
                        continue
                    if not patterns:
                        if parsed.netloc != base_host:
                            continue
                    elif not any(p.search(href) for p in patterns):
                        continue
                    # Strip query/fragment for deduplication on static article URLs
                    clean_href = href.split("#")[0]
                    if clean_href in seen_urls:
                        continue
                    seen_urls.add(clean_href)
                    title_hint = normalize_text(a.get_text(" ", strip=True))
                    candidates.append((clean_href, title_hint, now_iso))
                    if len(candidates) >= max_candidates:
                        break

        return candidates, errors

    def _extract_with_trafilatura(
        self,
        html: str,
        url: str,
        source: Dict[str, Any],
    ) -> Tuple[Optional[str], List[str], Optional[str]]:
        """Optional secondary extractor using trafilatura when source selectors miss."""
        try:
            import trafilatura  # type: ignore
        except ImportError:
            return None, [], "trafilatura not installed"

        try:
            extracted_json = trafilatura.extract(
                html,
                url=url,
                include_comments=False,
                include_tables=False,
                include_images=False,
                include_links=False,
                output_format="json",
                favor_precision=True,
            )
            if not extracted_json:
                return None, [], "trafilatura returned empty"
            data = json.loads(extracted_json)
            title = normalize_text(data.get("title") or "") or None
            raw_text = data.get("text") or ""
            paragraphs = []
            for line in raw_text.splitlines():
                p = normalize_text(line)
                if p and not is_noise_paragraph(p, language=source["language"]):
                    paragraphs.append(p)
            blocked, reason = detect_paywall_or_truncation(
                raw_html=html,
                paragraphs=paragraphs,
                extra_markers=source.get("paywall_markers", []),
                min_chars=source.get("min_chars", 150),
                min_paragraphs=source.get("min_paragraphs", 2),
            )
            if blocked:
                return title, paragraphs, reason
            return title, paragraphs, None
        except Exception as exc:
            return None, [], f"trafilatura error: {exc}"

    def fetch_source(
        self,
        source: Dict[str, Any],
        limit: int = 3,
    ) -> Tuple[List[RawArticle], SourceStatus]:
        """Fetch up to `limit` clean, non-paywalled articles from a single source."""
        sid = source["id"]
        sname = source["name"]
        status = SourceStatus(source_id=sid, source_name=sname, script=source["script"], status="no_articles")
        articles: List[RawArticle] = []
        accept_lang = "ja,en;q=0.5" if source["language"] == "ja" else (
            "zh-TW,zh-Hant;q=0.9,zh;q=0.7" if source["script"] == "zh-Hant" else "zh-CN,zh;q=0.9,en;q=0.5"
        )

        try:
            max_cand = max(limit * 4, 12)
            candidates, disc_errors = self._discover_links(source, max_candidates=max_cand)
            status.errors.extend(disc_errors)
            if not candidates:
                status.status = "blocked" if any("403" in e or "anti-bot" in e or "429" in e for e in disc_errors) else "error"
                return [], status

            for url, title_hint, pub_iso in candidates:
                if len(articles) >= limit:
                    break
                if self.request_delay > 0:
                    time.sleep(self.request_delay)
                html, err = self._get(url, accept_language=accept_lang)
                if err or not html:
                    if err:
                        status.errors.append(err)
                    continue

                title, paragraphs, skip_reason = extract_clean_article(
                    html=html,
                    content_selectors=source.get("content_selectors", []),
                    title_selectors=source.get("title_selectors", []),
                    remove_selectors=source.get("remove_selectors", []),
                    language=source["language"],
                    paywall_markers=source.get("paywall_markers", []),
                    min_chars=source.get("min_chars", 150),
                    min_paragraphs=source.get("min_paragraphs", 2),
                )

                # If selector extraction was merely too short (not an explicit paywall), try trafilatura
                if skip_reason and ("too few" in skip_reason or "too short" in skip_reason):
                    t_title, t_paras, t_skip = self._extract_with_trafilatura(html, url, source)
                    if not t_skip and t_paras:
                        title = t_title or title or title_hint
                        paragraphs = t_paras
                        skip_reason = None
                    elif t_skip and "paywall" in t_skip:
                        skip_reason = t_skip

                if skip_reason:
                    if any(k in skip_reason for k in ("paywall", "remaining-char", "isAccessibleForFree", "truncated")):
                        status.skipped_paywall += 1
                    logger.debug("[%s] Skipping %s: %s", sid, url, skip_reason)
                    continue

                final_title = title or title_hint
                if not final_title or not paragraphs:
                    continue

                final_pub = _extract_article_date(html, pub_iso)
                articles.append(
                    RawArticle(
                        source_id=sid,
                        source_name=sname,
                        language=source["language"],
                        script=source["script"],
                        url=url,
                        published_at=final_pub,
                        title=final_title,
                        paragraphs=paragraphs,
                    )
                )

            status.fetched = len(articles)
            if articles:
                status.status = "ok"
            elif status.skipped_paywall > 0:
                status.status = "blocked"
            elif status.errors:
                status.status = "error"
            else:
                status.status = "no_articles"
            return articles, status
        except Exception as exc:
            status.status = "error"
            status.errors.append(f"unexpected error: {type(exc).__name__}: {exc}")
            return articles, status

    def fetch_all(
        self,
        sources: List[Dict[str, Any]],
        limit_per_source: int = 2,
    ) -> Tuple[List[RawArticle], List[SourceStatus]]:
        all_articles: List[RawArticle] = []
        statuses: List[SourceStatus] = []
        for source in sources:
            arts, st = self.fetch_source(source, limit=limit_per_source)
            all_articles.extend(arts)
            statuses.append(st)
            logger.info(
                "Source %-8s (%s): status=%s fetched=%d skipped_paywall=%d errors=%d",
                st.source_id, st.script, st.status, st.fetched, st.skipped_paywall, len(st.errors),
            )
        return all_articles, statuses

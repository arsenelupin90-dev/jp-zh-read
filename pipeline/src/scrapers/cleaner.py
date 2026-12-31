"""HTML cleaning, chrome/ad stripping, and paywall/truncation detection."""
from __future__ import annotations

import re
import unicodedata
from typing import Iterable, List, Optional, Tuple

from bs4 import BeautifulSoup, Comment, Tag


# Elements that are always non-article chrome
GLOBAL_REMOVE_TAGS = (
    "script", "style", "noscript", "iframe", "svg", "canvas",
    "form", "button", "input", "select", "textarea",
    "header", "footer", "nav", "aside", "menu", "figure", "figcaption",
)

GLOBAL_REMOVE_SELECTORS = (
    "[role='navigation']",
    "[role='banner']",
    "[role='complementary']",
    "[role='contentinfo']",
    ".ad", ".ads", ".advert", ".advertisement", ".ad-container", ".ad-box",
    ".related", ".related-news", ".related-articles", ".recommend", ".recommendations",
    ".share", ".social-share", ".sns-share", ".share-bar", ".comments", ".comment-box",
    ".caption", ".photo-caption", ".img-caption", ".article-tags", ".tags",
    ".newsletter", ".subscribe", ".subscription", ".paywall", ".member-only",
    ".copyright", ".disclaimer", ".breadcrumb", ".breadcrumbs", ".sidebar",
)

# Common boilerplate/caption/byline/chrome phrases to drop when appearing as standalone lines
NOISE_LINE_PATTERNS = [
    re.compile(r"^(?:责任编辑|编辑|记者|来源|原标题|责编|审校|校对|作者|摄影|供图|图源|图片来自|图片来源|资料图|配图)[：:\s]"),
    re.compile(r"^(?:本文来自|转载自|版权声明|免责声明|未经授权|严禁转载|点击查看|延伸阅读|相关阅读|推荐阅读|更多新闻|关注我们|扫码关注|下载.{0,10}客户端)"),
    re.compile(r"^(?:▲|△|■|◆|●|※|\*)\s*"),
    re.compile(r"(?:（[^）]{1,40}(?:摄|供图|图|报道|编译|综合)）|\([^)]{1,40}(?:摄|供图|Photo|Reuters|AP|AFP)\)|图/\S{2,20}|圖/\S{2,20})\s*$"),
    re.compile(r"^(?:写真|撮影|図版|出典|関連記事|あわせて読みたい|おすすめ記事|編集部注|著作権|無断転載)"),
    re.compile(r"^(?:＝|＝.{1,20}(?:撮影|提供)|（.{1,30}撮影）)$"),
    re.compile(r"^(?:ADVERTISEMENT|Sponsored|Read more|Share this article|Follow us)", re.IGNORECASE),
    re.compile(r"^(?:文\s*/|圖\s*/|图\s*/|整理\s*/|編譯\s*/)"),
    # Chinese site footers, ICP/public-security filings, telecom/news licenses, app download lines
    re.compile(r"(?:[\u4e00-\u9fff]{1,2}ICP备\s*\d+|[\u4e00-\u9fff]{1,2}公网安备\s*\d+|ICP证|ICP備)", re.IGNORECASE),
    re.compile(r"(?:互联网新闻信息服务许可证|增值电信业务经营许可证|网络文化经营许可证|信息网络传播视听节目许可证|出版物经营许可证|广播电视节目制作经营许可证)"),
    re.compile(r"^(?:Android版|iOS版|iPhone版|iPad版|HarmonyOS版|鸿蒙版|Windows版|Mac版|客户端下载|下载客户端|扫码下载)$", re.IGNORECASE),
    re.compile(r"^(?:举报电话|违法和不良信息举报|不良信息举报|联系我们|关于我们|加入我们|广告服务|隐私政策|用户协议|网站声明)"),
    # Japanese sitewide maintenance / login suspension banners (e.g. Sankei)
    re.compile(r"メンテナンスのため、?会員のログイン機能を一時停止"),
    re.compile(r"^(?:【お知らせ】.*メンテナンス|システムメンテナンスのお知らせ)"),
    # German Leichte Sprache / public broadcaster UI chrome lines
    re.compile(r"^Der Link wurde in die Zwischenablage kopiert\.?$", re.IGNORECASE),
    re.compile(r"^(?:Podcast hören|Audio anhören|Video abspielen|Beitrag anhören|Hier hören|Vorlesen lassen)", re.IGNORECASE),
    re.compile(r"^(?:Mehr Nachrichten in Leichter Sprache|Alle Nachrichten in Leichter Sprache|Weitere Themen in Leichter Sprache|Zurück zur Übersicht|Zur Startseite)", re.IGNORECASE),
    re.compile(r"^(?:Artikel teilen|Teilen auf|Folgen Sie uns|Wörterbuch öffnen|Erklärung zur Barrierefreiheit|Impressum|Datenschutz|Kontakt)", re.IGNORECASE),
    re.compile(r"^(?:Alle Rechte vorbehalten|Stand:\s*\d|Aktualisiert:\s*\d)", re.IGNORECASE),
    re.compile(r"^Nachrichtenleicht\s*(?:–|-|\|)?\s*(?:Die Nachrichten|Nachrichten in Einfacher Sprache)?$", re.IGNORECASE),
]

# Universal paywall / truncation markers across JA & ZH news sites
DEFAULT_PAYWALL_MARKERS = (
    # Japanese
    "有料会員記事",
    "この記事は有料会員記事です",
    "この記事は有料記事です",
    "有料会員になると続き",
    "ここから先は有料会員",
    "ここから先は有料",
    "無料登録して続きを読む",
    "会員登録して続きを読む",
    "会員限定記事",
    "有料会員登録",
    # Chinese Simplified
    "付费阅读",
    "开通会员",
    "会员专享",
    "订阅后查看全文",
    "订阅后阅读全文",
    "登录后阅读全文",
    "此内容为订户专享",
    "订户专享",
    "试读结束",
    "购买单篇",
    "请登录后查看全部",
    "继续阅读请订阅",
    # Chinese Traditional
    "訂閱會員閱讀全文",
    "聯合報數位版會員限定",
    "成為會員即可閱讀全文",
    "付費會員限定",
    "會員限定內容",
    "付費訂閱後閱讀",
    # English fallback
    "Subscribe to continue reading",
    "Members only",
)

ELLIPSIS_TRUNCATION_RE = re.compile(r"(?:\.\.\.|…|……)\s*$")
WHITESPACE_RE = re.compile(r"[\t\r\f\v\u00a0\u200b\u200c\u200d\ufeff]+")
MULTI_SPACE_RE = re.compile(r" {2,}")
# Trailing credit tags like （共同） or 【新华社】 or [AP]
LEADING_DATELINE_RE = re.compile(r"^(?:【[^】]{1,20}】|（[^）]{1,15}(?:电|讯|报道)）|\s+)")


def make_soup(html: str) -> BeautifulSoup:
    """Create a BeautifulSoup parser using lxml if available, falling back to html.parser."""
    try:
        return BeautifulSoup(html, "lxml")
    except Exception:
        return BeautifulSoup(html, "html.parser")


def normalize_text(text: str) -> str:
    """Normalize unicode whitespace and remove invisible zero-width characters."""
    text = unicodedata.normalize("NFC", text or "")
    text = WHITESPACE_RE.sub(" ", text)
    text = MULTI_SPACE_RE.sub(" ", text)
    return text.strip()


def is_noise_paragraph(text: str, language: str = "zh") -> bool:
    """Return True if a line looks like chrome, ad copy, caption, byline, or tiny junk."""
    if not text:
        return True
    cleaned = text.strip()
    min_len = 8 if language in ("ja", "zh") else 20
    if len(cleaned) < min_len:
        # Allow a short legitimate sentence ending with proper punctuation
        if len(cleaned) >= 5 and cleaned[-1] in "。！？!?":
            return False
        if language == "de" and len(cleaned) >= 6 and cleaned[-1] in ".!?":
            return False
        return True
    for pat in NOISE_LINE_PATTERNS:
        if pat.search(cleaned):
            return True
    # Drop pure URL / copyright / date-only lines
    if re.match(r"^(?:https?://|www\.)", cleaned, re.IGNORECASE):
        return True
    if "©" in cleaned or "All Rights Reserved" in cleaned or "版权所有" in cleaned or "無断転載" in cleaned:
        return True
    return False


def detect_paywall_or_truncation(
    raw_html: str,
    paragraphs: List[str],
    extra_markers: Iterable[str] = (),
    min_chars: int = 150,
    min_paragraphs: int = 2,
) -> Tuple[bool, Optional[str]]:
    """Detect paywall, member-only gating, or truncated preview articles.

    Returns (is_blocked, reason).
    """
    html_lower = (raw_html or "").lower()
    # Quick structured metadata check for paywalled articles
    if re.search(r'"isaccessibleforfree"\s*:\s*(?:false|"false")', html_lower):
        return True, "schema.org isAccessibleForFree=false"
    if re.search(r'class=["\'][^"\']*(?:paywall-mask|member-paywall|paid-article-lock|premium-wall|nfzm-article-jumbotron--unauth|jumbotron--unauth)[^"\']*["\']', html_lower):
        return True, "paywall DOM container detected"

    # Extract plain text from html and joined paragraphs to check textual markers
    joined_paras = "\n".join(paragraphs)
    check_text = joined_paras
    if raw_html:
        soup = make_soup(raw_html)
        for tag in soup.find_all(("script", "style", "noscript", "nav", "header", "footer", "aside")):
            tag.decompose()
        visible_text = soup.get_text(" ", strip=True)
        # Only inspect marker strings within visible article/body text / extracted paragraphs
        # (avoid false positives from unrelated JSON config blobs or sitewide nav menu links like "会員限定記事")
        check_text = f"{joined_paras}\n{visible_text[:8000]}"

    markers = list(DEFAULT_PAYWALL_MARKERS) + list(extra_markers or ())
    for marker in markers:
        if not marker:
            continue
        # Special handling for Asahi "残りXXXX文字" paywall snippet
        if marker == "残り":
            if re.search(r"残り\s*\d+\s*文字", check_text):
                return True, "truncated remaining-char marker (残りN文字)"
            continue
        if marker in check_text:
            return True, f"paywall marker: {marker}"

    total_chars = sum(len(p) for p in paragraphs)
    if len(paragraphs) < min_paragraphs:
        return True, f"too few paragraphs ({len(paragraphs)} < {min_paragraphs})"
    if total_chars < min_chars:
        return True, f"article too short ({total_chars} < {min_chars} chars)"

    # Detect preview truncation ending with ellipsis on a very short body
    if total_chars < max(min_chars * 2, 350) and paragraphs and ELLIPSIS_TRUNCATION_RE.search(paragraphs[-1]):
        return True, "truncated preview ending with ellipsis"

    # Detect mid-sentence cutoff (e.g., infzm free preview ends mid-clause with no terminal punctuation)
    if paragraphs:
        last_para = paragraphs[-1].strip()
        if len(last_para) >= 12:
            last_ch = last_para[-1]
            # Require terminal sentence punctuation or closing quote/bracket/period
            has_terminal_punct = last_ch in "。！？!?」』”’”）)】》〉〗.:"
            # Only enforce on paragraphs containing CJK characters (avoid false positives on pure ASCII credits)
            if not has_terminal_punct and re.search(r"[\u4E00-\u9FFF\u3040-\u30FF]", last_para):
                return True, f"truncated mid-sentence preview (ends with '{last_para[-10:]}')"

    return False, None


def _strip_chrome_nodes(root: Tag, extra_selectors: Iterable[str] = ()) -> None:
    """Mutate a BeautifulSoup node in-place to remove ads, nav, captions, related links, etc."""
    for comment in root.find_all(string=lambda s: isinstance(s, Comment)):
        comment.extract()

    for tag in list(root.find_all(GLOBAL_REMOVE_TAGS)):
        tag.decompose()

    selectors = list(GLOBAL_REMOVE_SELECTORS) + list(extra_selectors or ())
    for sel in selectors:
        try:
            for node in list(root.select(sel)):
                # Never decompose the root container itself
                if node is not root:
                    node.decompose()
        except Exception:
            continue


def extract_clean_article(
    html: str,
    content_selectors: Iterable[str] = (),
    title_selectors: Iterable[str] = (),
    remove_selectors: Iterable[str] = (),
    language: str = "zh",
    paywall_markers: Iterable[str] = (),
    min_chars: int = 150,
    min_paragraphs: int = 2,
) -> Tuple[Optional[str], List[str], Optional[str]]:
    """Extract cleaned (title, paragraphs, skip_reason) from raw article HTML.

    Strips all HTML chrome, ads, nav, captions, related links, and returns raw article text only.
    If the article is paywalled or truncated, skip_reason is a non-empty string.
    """
    if not html or not html.strip():
        return None, [], "empty HTML"

    soup = make_soup(html)

    # Extract title before stripping header/chrome nodes
    title: Optional[str] = None
    for sel in list(title_selectors) + ["h1", "meta[property='og:title']", "title"]:
        node = soup.select_one(sel)
        if node is None:
            continue
        if node.name == "meta":
            cand = node.get("content", "")
        else:
            cand = node.get_text(" ", strip=True)
        cand = normalize_text(cand)
        if cand:
            # Strip trailing site suffix like " - 朝日新聞デジタル" / "：朝日新聞" / " | 联合早报"
            cand = re.split(
                r"\s*[|\-–—｜：:]\s*(?:朝日新聞|毎日新聞|時事通信|時事ドットコム|産経新聞|産経ニュース|澎湃新闻|南方周末|联合早报|联合报|聯合新聞網|UDN|nachrichtenleicht(?:\.de)?|NDR(?:\.de)?)",
                cand,
                flags=re.IGNORECASE,
            )[0].strip()
            title = cand
            break

    # Locate main article container
    container: Optional[Tag] = None
    for sel in list(content_selectors) + ["article", "main"]:
        try:
            found = soup.select_one(sel)
        except Exception:
            found = None
        if found is not None and len(found.get_text(strip=True)) >= 40:
            container = found
            break
    if container is None:
        container = soup.body if soup.body is not None else soup

    _strip_chrome_nodes(container, remove_selectors)

    paragraphs: List[str] = []
    seen = set()

    # Prefer explicit <p> blocks inside container
    p_nodes = container.find_all("p")
    if p_nodes:
        for p in p_nodes:
            # Skip nested paragraphs
            if p.find_parent("p") is not None:
                continue
            text = normalize_text(p.get_text("", strip=False))
            if not text or is_noise_paragraph(text, language=language):
                continue
            if text in seen:
                continue
            seen.add(text)
            paragraphs.append(text)

    # Fallback: split direct text blocks by newline / <br> if <p> yielded nothing useful
    if len(paragraphs) < min_paragraphs:
        for br in container.find_all("br"):
            br.replace_with("\n")
        raw_text = container.get_text("\n")
        for line in raw_text.splitlines():
            text = normalize_text(line)
            if not text or is_noise_paragraph(text, language=language):
                continue
            if text in seen:
                continue
            seen.add(text)
            paragraphs.append(text)

    # Check paywall/truncation on the original HTML + extracted paragraphs
    blocked, reason = detect_paywall_or_truncation(
        raw_html=html,
        paragraphs=paragraphs,
        extra_markers=paywall_markers,
        min_chars=min_chars,
        min_paragraphs=min_paragraphs,
    )
    if blocked:
        return title, paragraphs, reason

    # Also drop a duplicate first paragraph that exactly matches the title
    if title and paragraphs and paragraphs[0] == title:
        paragraphs = paragraphs[1:]

    if not title:
        return None, paragraphs, "missing article title"

    return title, paragraphs, None

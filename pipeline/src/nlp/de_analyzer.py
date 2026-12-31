"""German NLP analyzer with abbreviation-safe sentence splitting, Mediopunkt support, and basic lemmatization."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import List, Optional

# Common German abbreviations that end with a period and must NOT split sentences
GERMAN_ABBREVIATIONS = frozenset({
    "z.b", "d.h", "u.a", "bzw", "usw", "ca", "dr", "prof", "nr", "st",
    "mio", "mrd", "vgl", "bsp", "evtl", "ggf", "inkl", "max", "min",
    "tel", "str", "abt", "allg", "bes", "bzgl", "etc", "ff", "hr", "fr",
    "jan", "feb", "mär", "apr", "jun", "jul", "aug", "sep", "sept",
    "okt", "nov", "dez", "mo", "di", "mi", "do", "sa", "so", "jh",
    "s", "abs", "art", "bd", "hrsg", "u.ä", "v.a", "i.d.r",
})

# Multi-dot abbreviations normalized before splitting
_MULTI_DOT_ABBR_RE = re.compile(
    r"\b(?:z\.\s?B\.|d\.\s?h\.|u\.\s?a\.|u\.\s?ä\.|v\.\s?a\.|i\.\s?d\.\s?R\.|u\.\s?U\.|s\.\s?o\.|s\.\s?u\.)",
    re.IGNORECASE,
)

# German months (for ordinal date protection like "31. Dezember", "1. Mai")
_GERMAN_MONTHS = frozenset({
    "januar", "jänner", "februar", "märz", "april", "mai", "juni", "juli",
    "august", "september", "oktober", "november", "dezember",
})

# Placeholder character (private use area) used internally during sentence splitting
_DOT_PLACEHOLDER = "\uE000"

# Sentence splitter after . ! ? (optionally followed by closing quotes/parens)
_DE_SENT_SPLIT_RE = re.compile(r"([.!?]+[\"'”’»«„)\]]*)\s+")

# Tokenizer: German words including umlauts/eszett and Leichte Sprache Mediopunkt (·) or internal hyphen,
# numbers (with optional decimal/thousands separators), URLs/emails, punctuation, whitespace
_DE_TOKEN_RE = re.compile(
    r"https?://\S+"
    r"|www\.\S+"
    r"|[\w.%+-]+@[\w.-]+\.\w+"
    r"|\d+(?:[.,]\d+)*%?"
    r"|[A-Za-zÄÖÜäöüß]+(?:[·\-][A-Za-zÄÖÜäöüß]+)*"
    r"|[^\s]"
)

_DE_LETTER_RE = re.compile(r"[A-Za-zÄÖÜäöüß]")
_DIGIT_RE = re.compile(r"\d")
_MEDIOPUNKT = "·"

# Common German punctuation characters
_DE_PUNCT_CHARS = set(
    ".,;:!?…—–-()[]{}<>\"'„“”‚‘’»«/\\|@#%^&*_+=~`·§°€$£¥\t\n\r\u00a0\u3000"
)

# Compact high-frequency irregular / closed-class lemma overrides (lowercase key -> base lemma)
_DE_LEMMA_OVERRIDES = {
    "bin": "sein", "bist": "sein", "ist": "sein", "sind": "sein", "seid": "sein",
    "war": "sein", "warst": "sein", "waren": "sein", "wart": "sein", "gewesen": "sein",
    "sei": "sein", "seien": "sein", "wäre": "sein", "wären": "sein",
    "habe": "haben", "hast": "haben", "hat": "haben", "haben": "haben", "habt": "haben",
    "hatte": "haben", "hattest": "haben", "hatten": "haben", "hattet": "haben",
    "gehabt": "haben", "hätte": "haben", "hätten": "haben",
    "werde": "werden", "wirst": "werden", "wird": "werden", "werden": "werden", "werdet": "werden",
    "wurde": "werden", "wurdest": "werden", "wurden": "werden", "wurdet": "werden",
    "geworden": "werden", "worden": "werden", "würde": "werden", "würden": "werden",
    "kann": "können", "kannst": "können", "könnt": "können", "konnte": "können",
    "konnten": "können", "könnte": "können", "könnten": "können", "gekonnt": "können",
    "muss": "müssen", "musst": "müssen", "müsst": "müssen", "musste": "müssen",
    "mussten": "müssen", "müsste": "müssen", "müssten": "müssen", "gemusst": "müssen",
    "will": "wollen", "willst": "wollen", "wollt": "wollen", "wollte": "wollen",
    "wollten": "wollen", "gewollt": "wollen",
    "darf": "dürfen", "darfst": "dürfen", "dürft": "dürfen", "durfte": "dürfen",
    "durften": "dürfen", "dürfte": "dürfen", "dürften": "dürfen", "gedurft": "dürfen",
    "soll": "sollen", "sollst": "sollen", "sollt": "sollen", "sollte": "sollen",
    "sollten": "sollen", "gesollt": "sollen",
    "mag": "mögen", "magst": "mögen", "mögt": "mögen", "mochte": "mögen",
    "mochten": "mögen", "möchte": "mögen", "möchten": "mögen", "gemocht": "mögen",
    "gibt": "geben", "gab": "geben", "gegeben": "geben", "gibst": "geben",
    "geht": "gehen", "ging": "gehen", "gingen": "gehen", "gegangen": "gehen",
    "kommt": "kommen", "kam": "kommen", "kamen": "kommen", "gekommen": "kommen",
    "sagt": "sagen", "sagte": "sagen", "sagten": "sagen", "gesagt": "sagen",
    "macht": "machen", "machte": "machen", "machten": "machen", "gemacht": "machen",
    "sieht": "sehen", "sah": "sehen", "sahen": "sehen", "gesehen": "sehen",
    "weiß": "wissen", "weißt": "wissen", "wisst": "wissen", "wusste": "wissen",
    "gewusst": "wissen",
    "steht": "stehen", "stand": "stehen", "standen": "stehen", "gestanden": "stehen",
    "findet": "finden", "fand": "finden", "fanden": "finden", "gefunden": "finden",
    "bleibt": "bleiben", "blieb": "bleiben", "blieben": "bleiben", "geblieben": "bleiben",
    "liegt": "liegen", "lag": "liegen", "lagen": "liegen", "gelegen": "liegen",
    "heißt": "heißen", "hieß": "heißen", "geheißen": "heißen",
    "fährt": "fahren", "fuhr": "fahren", "fuhren": "fahren", "gefahren": "fahren",
    "nimmt": "nehmen", "nahm": "nehmen", "nahmen": "nehmen", "genommen": "nehmen",
    "spricht": "sprechen", "sprach": "sprechen", "sprachen": "sprechen", "gesprochen": "sprechen",
    "hilft": "helfen", "half": "helfen", "halfen": "helfen", "geholfen": "helfen",
    "trifft": "treffen", "traf": "treffen", "trafen": "treffen", "getroffen": "treffen",
    "lässt": "lassen", "ließ": "lassen", "ließen": "lassen", "gelassen": "lassen",
    "hält": "halten", "hielt": "halten", "hielten": "halten", "gehalten": "halten",
    "liest": "lesen", "las": "lesen", "lasen": "lesen", "gelesen": "lesen",
    "schreibt": "schreiben", "schrieb": "schreiben", "geschrieben": "schreiben",
    "bringt": "bringen", "brachte": "bringen", "brachten": "bringen", "gebracht": "bringen",
    "denkt": "denken", "dachte": "denken", "dachten": "denken", "gedacht": "denken",
    "kennt": "kennen", "kannte": "kennen", "gekannt": "kennen",
    "nennt": "nennen", "nannte": "nennen", "genannt": "nennen",
    "läuft": "laufen", "lief": "laufen", "gelaufen": "laufen",
    "fällt": "fallen", "fiel": "fallen", "gefallen": "fallen",
    "schläft": "schlafen", "schlief": "schlafen", "geschlafen": "schlafen",
    "trägt": "tragen", "trug": "tragen", "getragen": "tragen",
    "isst": "essen", "aß": "essen", "gegessen": "essen",
    "trinkt": "trinken", "trank": "trinken", "getrunken": "trinken",
    "beginnt": "beginnen", "begann": "beginnen", "begonnen": "beginnen",
    "gewinnt": "gewinnen", "gewann": "gewinnen", "gewonnen": "gewinnen",
    "verliert": "verlieren", "verlor": "verlieren", "verloren": "verlieren",
    "zieht": "ziehen", "zog": "ziehen", "gezogen": "ziehen",
    "schließt": "schließen", "schloss": "schließen", "geschlossen": "schließen",
    "steigt": "steigen", "stieg": "steigen", "gestiegen": "steigen",
    "entscheidet": "entscheiden", "entschied": "entscheiden", "entschieden": "entscheiden",
    "bekommt": "bekommen", "bekam": "bekommen", "bekommen": "bekommen",
    "versteht": "verstehen", "verstand": "verstehen", "verstanden": "verstehen",
    "erhält": "erhalten", "erhielt": "erhalten", "erhalten": "erhalten",
    "den": "der", "dem": "der", "des": "der", "denen": "der", "deren": "der",
    "eine": "ein", "einen": "ein", "einem": "ein", "einer": "ein", "eines": "ein",
    "keine": "kein", "keinen": "kein", "keinem": "kein", "keiner": "kein", "keines": "kein",
    "meine": "mein", "meinen": "mein", "meinem": "mein", "meiner": "mein", "meines": "mein",
    "deine": "dein", "deinen": "dein", "deinem": "dein", "deiner": "dein", "deines": "dein",
    "seine": "sein", "seinen": "sein", "seinem": "sein", "seiner": "sein", "seines": "sein",
    "ihre": "ihr", "ihren": "ihr", "ihrem": "ihr", "ihrer": "ihr", "ihres": "ihr",
    "unseren": "unser", "unserem": "unser", "unserer": "unser", "unseres": "unser",
    "diese": "dieser", "diesen": "dieser", "diesem": "dieser", "dieses": "dieser",
    "welche": "welcher", "welchen": "welcher", "welchem": "welcher", "welches": "welcher",
    "alle": "all", "allen": "all", "allem": "all", "aller": "all", "alles": "all",
    "viele": "viel", "vielen": "viel", "vielem": "viel", "vieler": "viel",
    "große": "groß", "großen": "groß", "großem": "groß", "großer": "groß", "großes": "groß",
    "neue": "neu", "neuen": "neu", "neuem": "neu", "neuer": "neu", "neues": "neu",
    "gute": "gut", "guten": "gut", "gutem": "gut", "guter": "gut", "gutes": "gut",
    "besser": "gut", "beste": "gut", "besten": "gut",
    "mehr": "viel", "meiste": "viel", "meisten": "viel",
    "größer": "groß", "größte": "groß", "größten": "groß",
    "menschen": "Mensch", "länder": "Land", "ländern": "Land", "städte": "Stadt",
    "städten": "Stadt", "kinder": "Kind", "kindern": "Kind", "jahre": "Jahr",
    "jahren": "Jahr", "jahres": "Jahr", "tage": "Tag", "tagen": "Tag", "tages": "Tag",
    "häuser": "Haus", "häusern": "Haus", "bücher": "Buch", "büchern": "Buch",
    "männer": "Mann", "männern": "Mann", "frauen": "Frau", "leute": "Leute",
    "leuten": "Leute", "schulen": "Schule", "zeitungen": "Zeitung",
    "regierungen": "Regierung", "nachrichten": "Nachricht", "arbeiten": "Arbeit",
    "stunden": "Stunde", "minuten": "Minute", "wochen": "Woche", "monate": "Monat",
    "monaten": "Monat", "monats": "Monat", "fragen": "Frage", "antworten": "Antwort",
    "probleme": "Problem", "problemen": "Problem", "straße": "Straße", "straßen": "Straße",
    "wege": "Weg", "wegen": "wegen", "zeiten": "Zeit", "möglichkeiten": "Möglichkeit",
    "unternehmen": "Unternehmen", "polizisten": "Polizist", "ärzte": "Arzt", "ärzten": "Arzt",
    "eltern": "Eltern", "freunde": "Freund", "freunden": "Freund", "augen": "Auge",
    "hände": "Hand", "händen": "Hand", "wörter": "Wort", "worte": "Wort",
    "preise": "Preis", "preisen": "Preis", "kosten": "Kosten", "tiere": "Tier",
    "tieren": "Tier", "bäume": "Baum", "bäumen": "Baum", "nächte": "Nacht",
    "nächten": "Nacht", "orte": "Ort", "orten": "Ort", "teile": "Teil", "teilen": "Teil",
}


def strip_mediopunkt(text: str) -> str:
    """Remove Leichte Sprache Mediopunkt ('·') separators from a word."""
    return (text or "").replace(_MEDIOPUNKT, "")


def is_punctuation(text: str) -> bool:
    if not text or not text.strip():
        return True
    return all(ch in _DE_PUNCT_CHARS for ch in text)


def _protect_german_dots(text: str) -> str:
    """Replace non-sentence-ending periods with a temporary placeholder."""
    # 1. Multi-dot abbreviations (z.B., d.h., u.a., ...)
    text = _MULTI_DOT_ABBR_RE.sub(lambda m: m.group(0).replace(".", _DOT_PLACEHOLDER), text)

    # 2. Decimal / version / thousands dots between digits (e.g., 2.0, 1.000)
    text = re.sub(r"(?<=\d)\.(?=\d)", _DOT_PLACEHOLDER, text)

    # 3. Ordinal dates before German month names (e.g., "31. Dezember", "1. Mai")
    def _protect_date(m: re.Match[str]) -> str:
        num, spaces, word = m.group(1), m.group(2), m.group(3)
        if word.lower() in _GERMAN_MONTHS:
            return f"{num}{_DOT_PLACEHOLDER}{spaces}{word}"
        return m.group(0)

    text = re.sub(r"\b(\d{1,2})\.(\s+)([A-Za-zÄÖÜäöüß]+)", _protect_date, text)

    # 4. Single-word abbreviations ending with a period (e.g., Dr., Prof., Nr., Mio., Mrd., ca., usw., bzw., St.)
    def _protect_abbr(m: re.Match[str]) -> str:
        word = m.group(1)
        if word.lower() in GERMAN_ABBREVIATIONS:
            return f"{word}{_DOT_PLACEHOLDER}"
        # Single uppercase initial followed by a period and capitalized word (e.g., "J. Schmidt")
        if len(word) == 1 and word.isupper():
            return f"{word}{_DOT_PLACEHOLDER}"
        return m.group(0)

    text = re.sub(r"\b([A-Za-zÄÖÜäöüß]+)\.(?=\s|$)", _protect_abbr, text)
    return text


def split_sentences_de(text: str) -> List[str]:
    """Split a German paragraph into sentences, respecting abbreviations, ordinal dates, and decimals."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []

    protected = _protect_german_dots(cleaned)
    parts = _DE_SENT_SPLIT_RE.split(protected)
    sentences: List[str] = []
    buf = ""
    for part in parts:
        if not part:
            continue
        if re.fullmatch(r"[.!?]+[\"'”’»«„)\]]*", part):
            buf += part
            sent = buf.replace(_DOT_PLACEHOLDER, ".").strip()
            if sent:
                sentences.append(sent)
            buf = ""
        else:
            if buf.strip():
                sent = buf.replace(_DOT_PLACEHOLDER, ".").strip()
                if sent:
                    sentences.append(sent)
            buf = part
    if buf.strip():
        sent = buf.replace(_DOT_PLACEHOLDER, ".").strip()
        if sent:
            sentences.append(sent)

    return sentences if sentences else [cleaned]


def normalize_de_lemma(surface: str) -> str:
    """Normalize a German word surface form into a lookup-friendly lemma.

    Strips Leichte Sprache Mediopunkt ('·'), applies compact irregular overrides,
    and preserves original capitalization when not overridden so nouns stay recognizable
    while lookup_de performs case-insensitive fallback.
    """
    raw = (surface or "").strip()
    if not raw:
        return ""
    clean = strip_mediopunkt(raw)
    low = clean.lower()
    if low in _DE_LEMMA_OVERRIDES:
        return _DE_LEMMA_OVERRIDES[low]
    return clean


@dataclass
class DeToken:
    surface: str        # Original surface form (may include Mediopunkt '·')
    lemma: str          # Normalized base/lookup form (Mediopunkt stripped)
    reading: str        # Always "" for German (Latin script)
    is_punct: bool
    pos: str


class GermanAnalyzer:
    """Lightweight offline German sentence splitter and tokenizer (0 AI quota)."""

    def __init__(self) -> None:
        self._backend = "rule"

    @property
    def backend(self) -> str:
        return self._backend

    def split_sentences(self, text: str) -> List[str]:
        return split_sentences_de(text)

    def tokenize(self, text: str) -> List[DeToken]:
        cleaned = (text or "").strip()
        if not cleaned:
            return []

        tokens: List[DeToken] = []
        for m in _DE_TOKEN_RE.finditer(cleaned):
            surface = m.group(0)
            if not surface or surface.isspace():
                continue

            # URLs / emails are kept as non-punct foreign tokens (excluded from vocab by packager)
            if surface.startswith(("http://", "https://", "www.")) or ("@" in surface and "." in surface):
                tokens.append(
                    DeToken(surface=surface, lemma=surface, reading="", is_punct=False, pos="foreign")
                )
                continue

            if is_punctuation(surface):
                tokens.append(
                    DeToken(surface=surface, lemma=surface, reading="", is_punct=True, pos="punct")
                )
                continue

            # Pure numbers / percentages / decimals
            if _DIGIT_RE.search(surface) and not _DE_LETTER_RE.search(surface):
                tokens.append(
                    DeToken(surface=surface, lemma=surface, reading="", is_punct=False, pos="number")
                )
                continue

            if not _DE_LETTER_RE.search(surface):
                tokens.append(
                    DeToken(surface=surface, lemma=surface, reading="", is_punct=True, pos="punct")
                )
                continue

            lemma = normalize_de_lemma(surface)
            tokens.append(
                DeToken(surface=surface, lemma=lemma, reading="", is_punct=False, pos="other")
            )

        return tokens


def tokenize_de(text: str) -> List[DeToken]:
    """Convenience helper matching standalone function style."""
    return GermanAnalyzer().tokenize(text)

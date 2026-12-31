// ============================================================
// Offline article/chapter title tokenizer (0 AI quota)
// Reuses body paragraph tokens + loaded VocabEntry cache
// ============================================================

import type { Article, Sentence, Token, VocabEntry } from '../types';

const MAX_MATCH_LEN = 12;

const JA_KANJI_RE = /[\u4E00-\u9FFF々ヶ]/;
const JA_KATAKANA_RE = /[\u30A0-\u30FFー]/;
const JA_HIRAGANA_RE = /[\u3040-\u309F]/;
const CJK_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/;
const ASCII_ALNUM_RE = /[A-Za-z0-9]/;
const DE_LETTER_RE = /[A-Za-zÄÖÜäöüß]/;
const WHITESPACE_RE = /\s/;
const PUNCT_OR_ASCII_ONLY_RE = /^[\s\p{P}\p{S}A-Za-z0-9]+$/u;

interface VocabMatch {
  vid: string;
  entry: VocabEntry;
}

function makePunctToken(s: string): Token {
  return {
    s,
    l: s,
    r: '',
    p: true,
    lvl: null,
    vid: null,
  };
}

function makeFallbackToken(s: string, lang: 'ja' | 'zh' | 'de'): Token {
  return {
    s,
    l: s,
    r: '',
    p: false,
    lvl: null,
    vid: `${lang}:${s}`,
  };
}

function isBetterToken(candidate: Token, existing: Token): boolean {
  const candScore =
    (candidate.vid ? 4 : 0) + (candidate.lvl ? 2 : 0) + (candidate.r ? 1 : 0);
  const existScore =
    (existing.vid ? 4 : 0) + (existing.lvl ? 2 : 0) + (existing.r ? 1 : 0);
  return candScore > existScore;
}

function getJaScriptClass(ch: string): 'kanji' | 'katakana' | 'hiragana' | null {
  if (JA_KANJI_RE.test(ch)) return 'kanji';
  if (JA_KATAKANA_RE.test(ch)) return 'katakana';
  if (JA_HIRAGANA_RE.test(ch)) return 'hiragana';
  return null;
}

export function buildTitleSentence(
  article: Article,
  vocabLookup?: ReadonlyMap<string, VocabEntry>
): Sentence {
  const title = article.title ?? '';
  const translationVi = article.title_vi || '';

  if (!title.trim()) {
    return {
      index: -1,
      text: title,
      translation_vi: translationVi,
      tokens: [],
    };
  }

  const surfaceToToken = new Map<string, Token>();
  for (const para of article.paragraphs) {
    for (const sent of para.sentences) {
      for (const tok of sent.tokens) {
        if (tok.p) continue;
        const surf = tok.s;
        if (!surf || !surf.trim()) continue;
        const existing = surfaceToToken.get(surf);
        if (!existing || isBetterToken(tok, existing)) {
          surfaceToToken.set(surf, tok);
        }
      }
    }
  }

  const vocabBySurface = new Map<string, VocabMatch>();
  if (vocabLookup) {
    for (const [vid, entry] of vocabLookup.entries()) {
      if (entry.language && entry.language !== article.language) continue;
      const candidates =
        article.script === 'zh-Hant'
          ? [entry.traditional, entry.lemma, entry.simplified]
          : article.language === 'de'
            ? [entry.lemma]
            : [entry.simplified, entry.lemma, entry.traditional];

      for (const raw of candidates) {
        if (!raw || !raw.trim()) continue;
        if (!vocabBySurface.has(raw)) {
          vocabBySurface.set(raw, { vid, entry });
        }
        if (article.language === 'de') {
          const lower = raw.toLowerCase();
          if (!vocabBySurface.has(lower)) {
            vocabBySurface.set(lower, { vid, entry });
          }
        }
      }
    }
  }

  if (article.language === 'de') {
    const surfaceToTokenLower = new Map<string, Token>();
    for (const [surf, tok] of surfaceToToken.entries()) {
      const lower = surf.toLowerCase();
      if (!surfaceToTokenLower.has(lower)) {
        surfaceToTokenLower.set(lower, tok);
      }
    }

    const tokens: Token[] = [];
    const totalLen = title.length;
    let i = 0;

    while (i < totalLen) {
      const ch = title[i];

      if (WHITESPACE_RE.test(ch)) {
        let j = i + 1;
        while (j < totalLen && WHITESPACE_RE.test(title[j])) {
          j++;
        }
        tokens.push(makePunctToken(title.slice(i, j)));
        i = j;
        continue;
      }

      if (DE_LETTER_RE.test(ch)) {
        let j = i + 1;
        while (j < totalLen) {
          const cur = title[j];
          if (DE_LETTER_RE.test(cur)) {
            j++;
          } else if (
            cur === '·' &&
            j + 1 < totalLen &&
            DE_LETTER_RE.test(title[j + 1])
          ) {
            j++;
          } else {
            break;
          }
        }
        const word = title.slice(i, j);
        const normalized = word.replace(/·/g, '');
        const lower = normalized.toLowerCase();

        const bodyTok =
          surfaceToToken.get(word) ??
          surfaceToToken.get(normalized) ??
          surfaceToTokenLower.get(lower);

        if (bodyTok) {
          tokens.push({ ...bodyTok, s: word, p: false });
        } else {
          const vocabHit =
            vocabBySurface.get(word) ??
            vocabBySurface.get(normalized) ??
            vocabBySurface.get(lower);
          if (vocabHit) {
            const { vid, entry } = vocabHit;
            tokens.push({
              s: word,
              l: entry.lemma || normalized,
              r: entry.reading || '',
              p: false,
              lvl: entry.level ?? null,
              vid,
            });
          } else {
            tokens.push(makeFallbackToken(word, 'de'));
          }
        }
        i = j;
        continue;
      }

      // Contiguous digits -> non-interactive token
      if (/[0-9]/.test(ch)) {
        let j = i + 1;
        while (j < totalLen && /[0-9]/.test(title[j])) {
          j++;
        }
        tokens.push(makePunctToken(title.slice(i, j)));
        i = j;
        continue;
      }

      tokens.push(makePunctToken(ch));
      i += 1;
    }

    return {
      index: -1,
      text: title,
      translation_vi: translationVi,
      tokens,
    };
  }

  const findMatchAt = (pos: number): { token: Token; length: number } | null => {
    const maxLen = Math.min(MAX_MATCH_LEN, title.length - pos);
    for (let len = maxLen; len >= 1; len--) {
      const sub = title.slice(pos, pos + len);
      if (PUNCT_OR_ASCII_ONLY_RE.test(sub)) continue;

      const bodyTok = surfaceToToken.get(sub);
      if (bodyTok) {
        return {
          token: {
            ...bodyTok,
            s: sub,
            p: false,
          },
          length: len,
        };
      }

      const vocabHit = vocabBySurface.get(sub);
      if (vocabHit) {
        const { vid, entry } = vocabHit;
        return {
          token: {
            s: sub,
            l: entry.lemma || sub,
            r: entry.reading || '',
            p: false,
            lvl: entry.level ?? null,
            vid,
          },
          length: len,
        };
      }
    }
    return null;
  };

  const tokens: Token[] = [];
  const totalLen = title.length;
  let i = 0;

  while (i < totalLen) {
    const ch = title[i];

    // Group contiguous whitespace as non-interactive punctuation
    if (WHITESPACE_RE.test(ch)) {
      let j = i + 1;
      while (j < totalLen && WHITESPACE_RE.test(title[j])) {
        j++;
      }
      tokens.push(makePunctToken(title.slice(i, j)));
      i = j;
      continue;
    }

    // Attempt longest-match against article body tokens and vocab cache
    const match = findMatchAt(i);
    if (match) {
      tokens.push(match.token);
      i += match.length;
      continue;
    }

    // Contiguous ASCII letters / digits -> non-interactive token
    if (ASCII_ALNUM_RE.test(ch)) {
      let j = i + 1;
      while (j < totalLen && ASCII_ALNUM_RE.test(title[j])) {
        j++;
      }
      tokens.push(makePunctToken(title.slice(i, j)));
      i = j;
      continue;
    }

    // Language-specific fallback for unmatched interactive spans
    if (article.language === 'ja') {
      const scriptClass = getJaScriptClass(ch);
      if (scriptClass) {
        let j = i + 1;
        while (j < totalLen) {
          if (getJaScriptClass(title[j]) !== scriptClass) break;
          // Stop if a known token starts at j so compounds aren't swallowed
          const lookahead = findMatchAt(j);
          if (lookahead && (lookahead.length >= 2 || scriptClass !== 'hiragana')) {
            break;
          }
          j++;
        }
        tokens.push(makeFallbackToken(title.slice(i, j), 'ja'));
        i = j;
        continue;
      }
    } else if (CJK_CHAR_RE.test(ch)) {
      // Chinese: unmatched single CJK char fallback (longest vocab match already checked)
      tokens.push(makeFallbackToken(ch, 'zh'));
      i += 1;
      continue;
    }

    // Any remaining character (punctuation, symbol, etc.)
    tokens.push(makePunctToken(ch));
    i += 1;
  }

  return {
    index: -1,
    text: title,
    translation_vi: translationVi,
    tokens,
  };
}

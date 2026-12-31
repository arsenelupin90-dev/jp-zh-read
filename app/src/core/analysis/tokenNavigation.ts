import type { HighlightMode, Paragraph, Sentence, Token } from '../types';

export interface SelectedTokenPos {
  paraListIdx: number;
  sentIdx: number;
  tokIdx: number;
  tokenKey: string;
}

const CJK_OR_KANA_RE =
  /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const GERMAN_LATIN_RE = /[A-Za-zÄÖÜäöüß]/;
const WORD_CHAR_RE =
  /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFFA-Za-zÄÖÜäöüß]/;

/**
 * Returns true if the token is currently highlighted in the reader
 * (consistent with RubyToken.tsx / theme.ts level & non-level word rules).
 */
export function isTokenHighlighted(
  token: Token,
  highlightMode: HighlightMode,
  hiddenLevels: ReadonlySet<string>
): boolean {
  if (token.p || !token.s.trim()) return false;
  if (highlightMode !== 'level') return true;
  if (token.lvl) return !hiddenLevels.has(token.lvl);
  if (
    CJK_OR_KANA_RE.test(token.s) ||
    (token.vid?.startsWith('de:') && GERMAN_LATIN_RE.test(token.s))
  ) {
    return !hiddenLevels.has('other');
  }
  return false;
}

/** O(1) neighbor lookup for word-popup left/right swipe without allocating a 20k-item array. */
export function findAdjacentInteractiveToken(
  paragraphs: Paragraph[],
  pos: SelectedTokenPos,
  delta: -1 | 1,
  titleSentence?: Sentence | null,
  filter?: (token: Token) => boolean
): { token: Token; sentence: Sentence; pos: SelectedTokenPos } | null {
  const matches = (tok: Token): boolean =>
    !tok.p &&
    Boolean(tok.s.trim()) &&
    WORD_CHAR_RE.test(tok.s) &&
    (!filter || filter(tok));

  let pIdx = pos.paraListIdx;
  let sIdx = pos.sentIdx;
  let tIdx = pos.tokIdx + delta;

  // Currently inside the interactive title row (paraListIdx === -1)
  if (pIdx === -1) {
    if (titleSentence) {
      const toks = titleSentence.tokens;
      while (tIdx >= 0 && tIdx < toks.length) {
        const tok = toks[tIdx];
        if (matches(tok)) {
          return {
            token: tok,
            sentence: titleSentence,
            pos: {
              paraListIdx: -1,
              sentIdx: 0,
              tokIdx: tIdx,
              tokenKey: `title:${tIdx}`,
            },
          };
        }
        tIdx += delta;
      }
    }
    if (delta < 0) return null;
    // Cross forward from end of title into first matching word of body
    pIdx = 0;
    sIdx = 0;
    tIdx = 0;
  }

  while (pIdx >= 0 && pIdx < paragraphs.length) {
    const para = paragraphs[pIdx];
    const sents = para.sentences;
    while (sIdx >= 0 && sIdx < sents.length) {
      const sent = sents[sIdx];
      const toks = sent.tokens;
      while (tIdx >= 0 && tIdx < toks.length) {
        const tok = toks[tIdx];
        if (matches(tok)) {
          return {
            token: tok,
            sentence: sent,
            pos: {
              paraListIdx: pIdx,
              sentIdx: sIdx,
              tokIdx: tIdx,
              tokenKey: `${para.index}:${sent.index}:${tIdx}`,
            },
          };
        }
        tIdx += delta;
      }
      sIdx += delta;
      if (sIdx >= 0 && sIdx < sents.length) {
        tIdx = delta > 0 ? 0 : sents[sIdx].tokens.length - 1;
      }
    }
    pIdx += delta;
    if (pIdx >= 0 && pIdx < paragraphs.length) {
      const nextSents = paragraphs[pIdx].sentences;
      sIdx = delta > 0 ? 0 : nextSents.length - 1;
      if (sIdx >= 0 && sIdx < nextSents.length) {
        tIdx = delta > 0 ? 0 : nextSents[sIdx].tokens.length - 1;
      }
    }
  }

  // Cross backward from start of body into last matching word of title
  if (delta < 0 && titleSentence) {
    const toks = titleSentence.tokens;
    for (let i = toks.length - 1; i >= 0; i--) {
      const tok = toks[i];
      if (matches(tok)) {
        return {
          token: tok,
          sentence: titleSentence,
          pos: {
            paraListIdx: -1,
            sentIdx: 0,
            tokIdx: i,
            tokenKey: `title:${i}`,
          },
        };
      }
    }
  }

  return null;
}

import { Platform } from 'react-native';
import type { Article, Token } from '../core/types';

export type ColorSchemeMode = 'light' | 'dark' | 'system';

export type WordStatusKey = 'new' | 'learning' | 'known';

export interface BadgeColors {
  bg: string;
  fg: string;
  border: string;
  highlightBg: string;
  bar: string;
}

export interface LevelDistributionSegment {
  level: string;
  label: string;
  count: number;
  percentage: number;
  colors: BadgeColors;
}

export interface ArticleLevelDistribution {
  dominant: string | null;
  totalLeveled: number;
  segments: LevelDistributionSegment[];
}

export interface ThemeColors {
  mode: 'light' | 'dark';
  // Surfaces
  background: string;
  surface: string;
  surfaceAlt: string;
  surfaceElevated: string;
  card: string;
  readerBackground: string;
  readerSurface: string;
  // Text
  text: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;
  // Borders & Dividers
  border: string;
  borderSubtle: string;
  divider: string;
  // Brand & Accents
  primary: string;
  primaryLight: string;
  primaryMuted: string;
  primaryText: string;
  // Semantic
  danger: string;
  dangerBg: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  info: string;
  infoBg: string;
  // Anki due counters & ratings
  ankiNew: string;
  ankiNewBg: string;
  ankiLearning: string;
  ankiLearningBg: string;
  ankiReview: string;
  ankiReviewBg: string;
  ankiHard: string;
  ankiHardBg: string;
  ankiEasy: string;
  ankiEasyBg: string;
  // Reader active sentence highlight
  activeSentenceBg: string;
  activeSentenceBorder: string;
  rubyText: string;
  hanVietText: string;
  // Overlay / Modal backdrop
  backdrop: string;
  // Badge maps
  levels: Record<string, BadgeColors>;
  statuses: Record<WordStatusKey, BadgeColors>;
  scripts: Record<'ja' | 'zh-Hans' | 'zh-Hant' | 'de', { bg: string; fg: string; border: string }>;
}

const lightLevels: Record<string, BadgeColors> = {
  // JLPT (5 distinct hues across the color wheel: N5 easiest -> N1 hardest)
  N5: { bg: '#DCFCE7', fg: '#14532D', border: '#4ADE80', highlightBg: 'rgba(22, 163, 74, 0.14)', bar: '#16A34A' },
  N4: { bg: '#DBEAFE', fg: '#1E3A8A', border: '#60A5FA', highlightBg: 'rgba(37, 99, 235, 0.14)', bar: '#2563EB' },
  N3: { bg: '#FEF9C3', fg: '#713F12', border: '#FACC15', highlightBg: 'rgba(202, 138, 4, 0.16)', bar: '#CA8A04' },
  N2: { bg: '#FFEDD5', fg: '#7C2D12', border: '#FB923C', highlightBg: 'rgba(234, 88, 12, 0.15)', bar: '#EA580C' },
  N1: { bg: '#FEE2E2', fg: '#7F1D1D', border: '#F87171', highlightBg: 'rgba(220, 38, 38, 0.15)', bar: '#DC2626' },

  // HSK 3.0 (7 distinct hues across the color wheel: HSK1..HSK6, HSK7-9)
  HSK1: { bg: '#DCFCE7', fg: '#14532D', border: '#4ADE80', highlightBg: 'rgba(22, 163, 74, 0.14)', bar: '#16A34A' },
  HSK2: { bg: '#E0F2FE', fg: '#0C4A6E', border: '#38BDF8', highlightBg: 'rgba(2, 132, 199, 0.14)', bar: '#0284C7' },
  HSK3: { bg: '#E0E7FF', fg: '#312E81', border: '#818CF8', highlightBg: 'rgba(79, 70, 229, 0.14)', bar: '#4F46E5' },
  HSK4: { bg: '#FEF3C7', fg: '#78350F', border: '#FBBF24', highlightBg: 'rgba(217, 119, 6, 0.15)', bar: '#D97706' },
  HSK5: { bg: '#FFEDD5', fg: '#7C2D12', border: '#FB923C', highlightBg: 'rgba(234, 88, 12, 0.15)', bar: '#EA580C' },
  HSK6: { bg: '#FEE2E2', fg: '#7F1D1D', border: '#F87171', highlightBg: 'rgba(220, 38, 38, 0.15)', bar: '#DC2626' },
  'HSK7-9': { bg: '#F3E8FF', fg: '#581C87', border: '#C084FC', highlightBg: 'rgba(147, 51, 234, 0.15)', bar: '#9333EA' },

  // CEFR German (6 distinct hues across the color wheel: A1 easiest -> C2 hardest)
  A1: { bg: '#DCFCE7', fg: '#14532D', border: '#4ADE80', highlightBg: 'rgba(22, 163, 74, 0.14)', bar: '#16A34A' },
  A2: { bg: '#CFFAFE', fg: '#164E63', border: '#22D3EE', highlightBg: 'rgba(8, 145, 178, 0.14)', bar: '#0891B2' },
  B1: { bg: '#DBEAFE', fg: '#1E3A8A', border: '#60A5FA', highlightBg: 'rgba(37, 99, 235, 0.14)', bar: '#2563EB' },
  B2: { bg: '#FEF3C7', fg: '#78350F', border: '#FBBF24', highlightBg: 'rgba(217, 119, 6, 0.15)', bar: '#D97706' },
  C1: { bg: '#FFEDD5', fg: '#7C2D12', border: '#FB923C', highlightBg: 'rgba(234, 88, 12, 0.15)', bar: '#EA580C' },
  C2: { bg: '#FEE2E2', fg: '#7F1D1D', border: '#F87171', highlightBg: 'rgba(220, 38, 38, 0.15)', bar: '#DC2626' },

  // Non-HSK / non-JLPT words (proper nouns, specialized terms, concepts)
  other: { bg: '#FCE7F3', fg: '#831843', border: '#F472B6', highlightBg: 'rgba(219, 39, 119, 0.12)', bar: '#DB2777' },

  // Fallback for null/unknown
  unknown: { bg: '#F1F5F9', fg: '#475569', border: '#CBD5E1', highlightBg: 'rgba(100, 116, 139, 0.10)', bar: '#94A3B8' },
};

const darkLevels: Record<string, BadgeColors> = {
  // JLPT (vivid bright bars & crisp readable fg/bg/border)
  N5: { bg: '#052E16', fg: '#86EFAC', border: '#16A34A', highlightBg: 'rgba(34, 197, 94, 0.22)', bar: '#22C55E' },
  N4: { bg: '#172554', fg: '#93C5FD', border: '#2563EB', highlightBg: 'rgba(96, 165, 250, 0.22)', bar: '#60A5FA' },
  N3: { bg: '#422006', fg: '#FEF08A', border: '#CA8A04', highlightBg: 'rgba(250, 204, 21, 0.22)', bar: '#FACC15' },
  N2: { bg: '#431407', fg: '#FDBA74', border: '#EA580C', highlightBg: 'rgba(251, 146, 60, 0.24)', bar: '#FB923C' },
  N1: { bg: '#450A0A', fg: '#FCA5A5', border: '#DC2626', highlightBg: 'rgba(248, 113, 113, 0.24)', bar: '#F87171' },

  // HSK 3.0 (7 distinct vivid hues)
  HSK1: { bg: '#052E16', fg: '#86EFAC', border: '#16A34A', highlightBg: 'rgba(34, 197, 94, 0.22)', bar: '#22C55E' },
  HSK2: { bg: '#082F49', fg: '#7DD3FC', border: '#0284C7', highlightBg: 'rgba(56, 189, 248, 0.22)', bar: '#38BDF8' },
  HSK3: { bg: '#1E1B4B', fg: '#A5B4FC', border: '#4F46E5', highlightBg: 'rgba(129, 140, 248, 0.24)', bar: '#818CF8' },
  HSK4: { bg: '#451A03', fg: '#FDE68A', border: '#D97706', highlightBg: 'rgba(251, 191, 36, 0.22)', bar: '#FBBF24' },
  HSK5: { bg: '#431407', fg: '#FDBA74', border: '#EA580C', highlightBg: 'rgba(251, 146, 60, 0.24)', bar: '#FB923C' },
  HSK6: { bg: '#450A0A', fg: '#FCA5A5', border: '#DC2626', highlightBg: 'rgba(248, 113, 113, 0.24)', bar: '#F87171' },
  'HSK7-9': { bg: '#3B0764', fg: '#D8B4FE', border: '#9333EA', highlightBg: 'rgba(192, 132, 252, 0.24)', bar: '#C084FC' },

  // CEFR German (6 distinct high-contrast hues on dark background)
  A1: { bg: '#052E16', fg: '#86EFAC', border: '#22C55E', highlightBg: 'rgba(34, 197, 94, 0.22)', bar: '#22C55E' },
  A2: { bg: '#083344', fg: '#67E8F9', border: '#06B6D4', highlightBg: 'rgba(34, 211, 238, 0.22)', bar: '#22D3EE' },
  B1: { bg: '#172554', fg: '#93C5FD', border: '#3B82F6', highlightBg: 'rgba(96, 165, 250, 0.22)', bar: '#60A5FA' },
  B2: { bg: '#451A03', fg: '#FDE68A', border: '#D97706', highlightBg: 'rgba(251, 191, 36, 0.22)', bar: '#FBBF24' },
  C1: { bg: '#431407', fg: '#FDBA74', border: '#EA580C', highlightBg: 'rgba(251, 146, 60, 0.24)', bar: '#FB923C' },
  C2: { bg: '#450A0A', fg: '#FCA5A5', border: '#DC2626', highlightBg: 'rgba(248, 113, 113, 0.24)', bar: '#F87171' },

  // Non-HSK / non-JLPT words (vivid rose-pink)
  other: { bg: '#500724', fg: '#FBCFE8', border: '#DB2777', highlightBg: 'rgba(244, 114, 182, 0.18)', bar: '#F472B6' },

  unknown: { bg: '#1E293B', fg: '#CBD5E1', border: '#475569', highlightBg: 'rgba(148, 163, 184, 0.14)', bar: '#64748B' },
};

const lightStatuses: Record<WordStatusKey, BadgeColors> = {
  new: { bg: '#EAF2FF', fg: '#1D5FD1', border: '#BDD4FA', highlightBg: 'rgba(29, 95, 209, 0.12)', bar: '#2563EB' },
  learning: { bg: '#FFF4E0', fg: '#A85D00', border: '#F5D49B', highlightBg: 'rgba(217, 119, 6, 0.16)', bar: '#D97706' },
  known: { bg: '#E7F6EC', fg: '#157347', border: '#B6E0C5', highlightBg: 'rgba(21, 115, 71, 0.08)', bar: '#16A34A' },
};

const darkStatuses: Record<WordStatusKey, BadgeColors> = {
  new: { bg: '#162847', fg: '#7DB2FF', border: '#254275', highlightBg: 'rgba(125, 178, 255, 0.20)', bar: '#60A5FA' },
  learning: { bg: '#3B2910', fg: '#FFBD66', border: '#63441A', highlightBg: 'rgba(255, 189, 102, 0.22)', bar: '#FBBF24' },
  known: { bg: '#123022', fg: '#6BD99D', border: '#1E523A', highlightBg: 'rgba(107, 217, 157, 0.12)', bar: '#22C55E' },
};

export const lightTheme: ThemeColors = {
  mode: 'light',
  // Warm paper-like reading-first palette
  background: '#F6F4EF',
  surface: '#FFFFFF',
  surfaceAlt: '#EFECE4',
  surfaceElevated: '#FFFFFF',
  card: '#FFFFFF',
  readerBackground: '#FAF8F3',
  readerSurface: '#FFFFFF',

  text: '#1B1D21',
  textSecondary: '#4E5562',
  textMuted: '#78808F',
  textInverse: '#FFFFFF',

  border: '#E2DDD2',
  borderSubtle: '#ECE8DF',
  divider: '#E6E1D7',

  primary: '#235952', // Deep reading-friendly teal/pine
  primaryLight: '#2F756C',
  primaryMuted: '#E3F0ED',
  primaryText: '#FFFFFF',

  danger: '#C62828',
  dangerBg: '#FDECEC',
  success: '#1D7A4C',
  successBg: '#E6F5ED',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  info: '#1D5FD1',
  infoBg: '#EAF2FF',

  // Anki standard colors (blue / red / green)
  ankiNew: '#1E66D0',
  ankiNewBg: '#E8F1FC',
  ankiLearning: '#C93A2B',
  ankiLearningBg: '#FDECEB',
  ankiReview: '#1D7F4A',
  ankiReviewBg: '#E6F6EC',
  ankiHard: '#B45309',
  ankiHardBg: '#FFF3DF',
  ankiEasy: '#0E7490',
  ankiEasyBg: '#E5F5FA',

  activeSentenceBg: '#FFF7DA',
  activeSentenceBorder: '#E2B83B',
  rubyText: '#5A616E',
  hanVietText: '#235952',

  backdrop: 'rgba(18, 20, 24, 0.45)',

  levels: lightLevels,
  statuses: lightStatuses,
  scripts: {
    ja: { bg: '#F4ECFF', fg: '#5E2D9C', border: '#DBC7F5' },
    'zh-Hans': { bg: '#E6F4F1', fg: '#166057', border: '#B6DFD7' },
    'zh-Hant': { bg: '#FFF0E6', fg: '#9E4713', border: '#F5CBB0' },
    de: { bg: '#E0F2FE', fg: '#075985', border: '#7DD3FC' },
  },
};

export const darkTheme: ThemeColors = {
  mode: 'dark',
  background: '#121417',
  surface: '#1A1D22',
  surfaceAlt: '#22262D',
  surfaceElevated: '#232830',
  card: '#1A1D22',
  readerBackground: '#15181C',
  readerSurface: '#1C2026',

  text: '#ECEEF2',
  textSecondary: '#B3BAC7',
  textMuted: '#7E8696',
  textInverse: '#121417',

  border: '#2B303A',
  borderSubtle: '#22262E',
  divider: '#262B33',

  primary: '#52B3A6',
  primaryLight: '#72C7BC',
  primaryMuted: '#1A3431',
  primaryText: '#0E1F1D',

  danger: '#FF7070',
  dangerBg: '#3A1A1A',
  success: '#5AD193',
  successBg: '#133022',
  warning: '#FFB85C',
  warningBg: '#3B2810',
  info: '#70A9FF',
  infoBg: '#172947',

  ankiNew: '#66A3FF',
  ankiNewBg: '#162845',
  ankiLearning: '#FF7B6B',
  ankiLearningBg: '#3D1C19',
  ankiReview: '#5BD18F',
  ankiReviewBg: '#123121',
  ankiHard: '#FFB85C',
  ankiHardBg: '#3B2910',
  ankiEasy: '#67D3EB',
  ankiEasyBg: '#11303A',

  activeSentenceBg: '#2E2918',
  activeSentenceBorder: '#D4A82E',
  rubyText: '#A3ABB8',
  hanVietText: '#72C7BC',

  backdrop: 'rgba(0, 0, 0, 0.65)',

  levels: darkLevels,
  statuses: darkStatuses,
  scripts: {
    ja: { bg: '#2A1D40', fg: '#C8A3FF', border: '#462F6B' },
    'zh-Hans': { bg: '#15312D', fg: '#6BD4C6', border: '#21524B' },
    'zh-Hant': { bg: '#382214', fg: '#FFB17D', border: '#5E3820' },
    de: { bg: '#0C2D48', fg: '#7DD3FC', border: '#1E4E79' },
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const cjkFontFamily = Platform.select({
  ios: undefined, // System PingFang / Hiragino automatically selected per glyph
  android: 'sans-serif',
  default: undefined,
});

export const typography = {
  screenTitle: { fontSize: 24, lineHeight: 32, fontWeight: '700' as const },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontWeight: '700' as const },
  cardTitle: { fontSize: 18, lineHeight: 27, fontWeight: '600' as const, fontFamily: cjkFontFamily },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const },
  bodyMedium: { fontSize: 15, lineHeight: 22, fontWeight: '500' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const },
  // Reader CJK typography — generous vertical space for ruby (Furigana / Pinyin)
  readerToken: { fontSize: 20, lineHeight: 28, fontWeight: '400' as const, fontFamily: cjkFontFamily },
  readerRuby: { fontSize: 10.5, lineHeight: 14, fontWeight: '500' as const },
  readerTranslation: { fontSize: 14.5, lineHeight: 22, fontWeight: '400' as const },
  // Flashcard CJK hero
  flashcardWord: { fontSize: 42, lineHeight: 56, fontWeight: '600' as const, fontFamily: cjkFontFamily },
  flashcardReading: { fontSize: 20, lineHeight: 28, fontWeight: '500' as const },
} as const;

export function getTheme(mode: 'light' | 'dark'): ThemeColors {
  return mode === 'dark' ? darkTheme : lightTheme;
}

export function getLevelBadgeColors(theme: ThemeColors, level?: string | null): BadgeColors {
  if (!level) return theme.levels.unknown;
  return theme.levels[level] ?? theme.levels.unknown;
}

export function getStatusBadgeColors(theme: ThemeColors, status?: WordStatusKey | null): BadgeColors {
  if (!status) return theme.statuses.new;
  return theme.statuses[status] ?? theme.statuses.new;
}

export function getScriptLabel(script: 'ja' | 'zh-Hans' | 'zh-Hant' | 'de'): string {
  switch (script) {
    case 'ja':
      return '日本語';
    case 'zh-Hans':
      return 'Giản thể';
    case 'zh-Hant':
      return 'Phồn thể';
    case 'de':
      return 'Tiếng Đức';
  }
}

export function getStatusLabel(status: WordStatusKey): string {
  switch (status) {
    case 'new':
      return 'Chưa biết';
    case 'learning':
      return 'Đang học';
    case 'known':
      return 'Đã thuộc';
  }
}

export const NEWSPAPER_SOURCES = [
  { id: 'asahi', name: '朝日新聞', label: 'Asahi (朝日新聞)', language: 'ja' as const, script: 'ja' as const },
  { id: 'jiji', name: '時事通信', label: 'Jiji (時事通信)', language: 'ja' as const, script: 'ja' as const },
  { id: 'sankei', name: '産経新聞', label: 'Sankei (産経新聞)', language: 'ja' as const, script: 'ja' as const },
  { id: 'thepaper', name: '澎湃新闻', label: '澎湃新闻', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'infzm', name: '南方周末', label: '南方周末', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'zaobao', name: '联合早报', label: '联合早报', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'udn', name: '联合报', label: '联合报', language: 'zh' as const, script: 'zh-Hant' as const },
  { id: 'nachrichtenleicht', name: 'Nachrichtenleicht', label: 'Nachrichtenleicht (DE)', language: 'de' as const, script: 'de' as const },
  { id: 'ndr_leicht', name: 'NDR Leichte Sprache', label: 'NDR Leichte Sprache (DE)', language: 'de' as const, script: 'de' as const },
] as const;

const ZH_LEVEL_ORDER = ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6', 'HSK7-9'] as const;
const JA_LEVEL_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
const DE_LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

const WORD_CHAR_RE = /[\p{L}]/u;
const PURE_NUMBER_OR_PUNCT_RE = /^[\d.,:%+\-/\s–—„“‚‘»«"'()\[\]{}!?…;]+$/;

export function isNonLevelWordToken(token: Token): boolean {
  if (token.p || token.lvl) return false;
  const s = (token.s ?? '').trim();
  if (!s) return false;
  if (PURE_NUMBER_OR_PUNCT_RE.test(s)) return false;
  return WORD_CHAR_RE.test(s);
}

export function computeArticleLevelDistribution(
  article: Article,
  theme: ThemeColors
): ArticleLevelDistribution {
  const order: readonly string[] =
    article.language === 'zh'
      ? ZH_LEVEL_ORDER
      : article.language === 'de'
        ? DE_LEVEL_ORDER
        : JA_LEVEL_ORDER;

  // 1. Compute unique-word counts from article.paragraphs (deduplicated by vid or surface)
  const seen = new Map<string, string>();
  let hasAnyTokens = false;
  for (const para of article.paragraphs ?? []) {
    for (const sent of para.sentences ?? []) {
      for (const tok of sent.tokens ?? []) {
        if (tok.p) continue;
        const s = (tok.s ?? '').trim();
        if (!s) continue;
        hasAnyTokens = true;
        const key = tok.vid || `raw:${s}`;
        if (tok.lvl) {
          if (!seen.has(key)) seen.set(key, tok.lvl);
        } else if (isNonLevelWordToken(tok)) {
          if (!seen.has(key)) seen.set(key, 'other');
        }
      }
    }
  }

  let counts: Record<string, number> = {};
  let totalLeveled = 0;
  let fallbackPercentages: Record<string, number> | undefined;

  if (hasAnyTokens && seen.size > 0) {
    for (const lvl of seen.values()) {
      counts[lvl] = (counts[lvl] ?? 0) + 1;
      totalLeveled += 1;
    }
  } else {
    // 2. Fallback to article.level_summary.percentages / counts
    const summary = article.level_summary;
    const rawCounts = summary?.counts ?? {};
    const rawPct = summary?.percentages;
    const countSum = Object.values(rawCounts).reduce(
      (acc, v) => acc + (Number(v) > 0 ? Number(v) : 0),
      0
    );

    if (countSum > 0) {
      counts = rawCounts;
      totalLeveled =
        typeof summary?.total_leveled === 'number' && summary.total_leveled > 0
          ? summary.total_leveled
          : countSum;
      fallbackPercentages = rawPct;
    } else if (rawPct && Object.keys(rawPct).length > 0) {
      fallbackPercentages = rawPct;
      totalLeveled =
        typeof summary?.total_leveled === 'number' && summary.total_leveled > 0
          ? summary.total_leveled
          : 0;
    }
  }

  const orderedLevels = [...order];
  for (const key of Object.keys(counts)) {
    if (key !== 'other' && !orderedLevels.includes(key)) orderedLevels.push(key);
  }
  if (fallbackPercentages) {
    for (const key of Object.keys(fallbackPercentages)) {
      if (key !== 'other' && !orderedLevels.includes(key)) orderedLevels.push(key);
    }
  }
  if ((counts.other ?? 0) > 0) {
    orderedLevels.push('other');
  }

  const segments: LevelDistributionSegment[] = [];
  let dominant: string | null = null;
  let highestPct = -1;

  for (const level of orderedLevels) {
    const count = Number(counts[level] ?? 0);
    let percentage = 0;

    if (totalLeveled > 0 && count > 0) {
      percentage =
        fallbackPercentages &&
        typeof fallbackPercentages[level] === 'number' &&
        fallbackPercentages[level] > 0
          ? Math.round(fallbackPercentages[level] * 10) / 10
          : Math.round((count * 1000) / totalLeveled) / 10;
    } else if (
      fallbackPercentages &&
      typeof fallbackPercentages[level] === 'number' &&
      fallbackPercentages[level] > 0
    ) {
      percentage = Math.round(fallbackPercentages[level] * 10) / 10;
    }

    if (percentage > 0 || count > 0) {
      segments.push({
        level,
        label: level === 'other' ? 'Khác' : level,
        count,
        percentage,
        colors: getLevelBadgeColors(theme, level),
      });
      // Tie-breaker: >= while iterating easiest -> hardest selects harder level
      if (level !== 'other' && percentage >= highestPct) {
        highestPct = percentage;
        dominant = level;
      }
    }
  }

  if (!dominant && article.level_summary?.dominant) {
    dominant = String(article.level_summary.dominant);
  }

  return {
    dominant,
    totalLeveled,
    segments,
  };
}

export const TTS_SPEEDS = [0.6, 0.8, 1.0, 1.25, 1.5, 1.75, 2.0] as const;

export function formatPublishedDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

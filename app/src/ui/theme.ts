import { Platform } from 'react-native';

export type ColorSchemeMode = 'light' | 'dark' | 'system';

export type WordStatusKey = 'new' | 'learning' | 'known';

export interface BadgeColors {
  bg: string;
  fg: string;
  border: string;
  highlightBg: string;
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
  scripts: Record<'ja' | 'zh-Hans' | 'zh-Hant', { bg: string; fg: string; border: string }>;
}

const lightLevels: Record<string, BadgeColors> = {
  // JLPT (N5 easiest -> N1 hardest)
  N5: { bg: '#E6F7EE', fg: '#136B3F', border: '#B2E4C8', highlightBg: 'rgba(19, 107, 63, 0.12)' },
  N4: { bg: '#E4F4FA', fg: '#0E6285', border: '#B0DCEE', highlightBg: 'rgba(14, 98, 133, 0.12)' },
  N3: { bg: '#EEF2FF', fg: '#3249A8', border: '#C7D2FE', highlightBg: 'rgba(50, 73, 168, 0.12)' },
  N2: { bg: '#FFF4E5', fg: '#A35200', border: '#FFD8A8', highlightBg: 'rgba(163, 82, 0, 0.13)' },
  N1: { bg: '#FDECEC', fg: '#A61E2A', border: '#F8C4C9', highlightBg: 'rgba(166, 30, 42, 0.13)' },

  // HSK 3.0 (HSK1..HSK6, HSK7-9)
  HSK1: { bg: '#E6F7EE', fg: '#136B3F', border: '#B2E4C8', highlightBg: 'rgba(19, 107, 63, 0.12)' },
  HSK2: { bg: '#E3F6F5', fg: '#0F6B66', border: '#B2E2DF', highlightBg: 'rgba(15, 107, 102, 0.12)' },
  HSK3: { bg: '#E4F4FA', fg: '#0E6285', border: '#B0DCEE', highlightBg: 'rgba(14, 98, 133, 0.12)' },
  HSK4: { bg: '#EEF2FF', fg: '#3249A8', border: '#C7D2FE', highlightBg: 'rgba(50, 73, 168, 0.12)' },
  HSK5: { bg: '#F5EEFF', fg: '#62319E', border: '#D9C2F7', highlightBg: 'rgba(98, 49, 158, 0.13)' },
  HSK6: { bg: '#FFF4E5', fg: '#A35200', border: '#FFD8A8', highlightBg: 'rgba(163, 82, 0, 0.13)' },
  'HSK7-9': { bg: '#FDECEC', fg: '#A61E2A', border: '#F8C4C9', highlightBg: 'rgba(166, 30, 42, 0.14)' },

  // Fallback for null/unknown
  unknown: { bg: '#F1F2F4', fg: '#5B6270', border: '#DDE1E7', highlightBg: 'rgba(91, 98, 112, 0.08)' },
};

const darkLevels: Record<string, BadgeColors> = {
  // JLPT
  N5: { bg: '#123124', fg: '#6FE0A1', border: '#1E523B', highlightBg: 'rgba(111, 224, 161, 0.18)' },
  N4: { bg: '#112D3A', fg: '#6CCDF0', border: '#1D4B61', highlightBg: 'rgba(108, 205, 240, 0.18)' },
  N3: { bg: '#1E2547', fg: '#9DB0FF', border: '#313D75', highlightBg: 'rgba(157, 176, 255, 0.20)' },
  N2: { bg: '#3B2610', fg: '#FFB86B', border: '#613E19', highlightBg: 'rgba(255, 184, 107, 0.20)' },
  N1: { bg: '#3D181C', fg: '#FF8A94', border: '#66282E', highlightBg: 'rgba(255, 138, 148, 0.22)' },

  // HSK 3.0
  HSK1: { bg: '#123124', fg: '#6FE0A1', border: '#1E523B', highlightBg: 'rgba(111, 224, 161, 0.18)' },
  HSK2: { bg: '#103130', fg: '#6CE0D9', border: '#1A524F', highlightBg: 'rgba(108, 224, 217, 0.18)' },
  HSK3: { bg: '#112D3A', fg: '#6CCDF0', border: '#1D4B61', highlightBg: 'rgba(108, 205, 240, 0.18)' },
  HSK4: { bg: '#1E2547', fg: '#9DB0FF', border: '#313D75', highlightBg: 'rgba(157, 176, 255, 0.20)' },
  HSK5: { bg: '#2B1D42', fg: '#C9A4FF', border: '#462F6B', highlightBg: 'rgba(201, 164, 255, 0.20)' },
  HSK6: { bg: '#3B2610', fg: '#FFB86B', border: '#613E19', highlightBg: 'rgba(255, 184, 107, 0.20)' },
  'HSK7-9': { bg: '#3D181C', fg: '#FF8A94', border: '#66282E', highlightBg: 'rgba(255, 138, 148, 0.22)' },

  unknown: { bg: '#252830', fg: '#A3AABB', border: '#343945', highlightBg: 'rgba(163, 170, 187, 0.12)' },
};

const lightStatuses: Record<WordStatusKey, BadgeColors> = {
  new: { bg: '#EAF2FF', fg: '#1D5FD1', border: '#BDD4FA', highlightBg: 'rgba(29, 95, 209, 0.12)' },
  learning: { bg: '#FFF4E0', fg: '#A85D00', border: '#F5D49B', highlightBg: 'rgba(217, 119, 6, 0.16)' },
  known: { bg: '#E7F6EC', fg: '#157347', border: '#B6E0C5', highlightBg: 'rgba(21, 115, 71, 0.08)' },
};

const darkStatuses: Record<WordStatusKey, BadgeColors> = {
  new: { bg: '#162847', fg: '#7DB2FF', border: '#254275', highlightBg: 'rgba(125, 178, 255, 0.20)' },
  learning: { bg: '#3B2910', fg: '#FFBD66', border: '#63441A', highlightBg: 'rgba(255, 189, 102, 0.22)' },
  known: { bg: '#123022', fg: '#6BD99D', border: '#1E523A', highlightBg: 'rgba(107, 217, 157, 0.12)' },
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

export function getScriptLabel(script: 'ja' | 'zh-Hans' | 'zh-Hant'): string {
  switch (script) {
    case 'ja':
      return '日本語';
    case 'zh-Hans':
      return 'Giản thể';
    case 'zh-Hant':
      return 'Phồn thể';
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
  { id: 'mainichi', name: '毎日新聞', label: 'Mainichi (毎日新聞)', language: 'ja' as const, script: 'ja' as const },
  { id: 'thepaper', name: '澎湃新闻', label: '澎湃新闻', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'infzm', name: '南方周末', label: '南方周末', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'zaobao', name: '联合早报', label: '联合早报', language: 'zh' as const, script: 'zh-Hans' as const },
  { id: 'udn', name: '联合报', label: '联合报', language: 'zh' as const, script: 'zh-Hant' as const },
] as const;

export const TTS_SPEEDS = [0.6, 0.8, 1.0, 1.25, 1.5] as const;

export function formatPublishedDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

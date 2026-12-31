import { AppSettings, StudySwipeConfig, StudyTapConfig } from '../types';

export const DEFAULT_DECK_IDS = {
  JAPANESE: 'deck_ja_default',
  CHINESE: 'deck_zh_default',
  GERMAN: 'deck_de_default',
} as const;

export const DEFAULT_STUDY_SWIPE_CONFIG: StudySwipeConfig = {
  enabled: true,
  frontLeft: 'reveal',
  frontRight: 'reveal',
  frontUp: 'reveal',
  frontDown: 'speak',
  backLeft: 'again',
  backRight: 'good',
  backUp: 'easy',
  backDown: 'hard',
};

export const DEFAULT_STUDY_TAP_CONFIG: StudyTapConfig = {
  tapFrontToReveal: true,
  tapBackEnabled: false,
  backTapLeft: 'again',
  backTapCenter: 'good',
  backTapRight: 'easy',
};

export const DEFAULT_SETTINGS: AppSettings = {
  feedUrl: 'https://raw.githubusercontent.com/arsenelupin90-dev/jp-zh-read/main/docs/feed/manifest.json',
  autoSync: true,
  defaultTtsRate: 0.9,
  showFuriganaPinyin: true,
  showHanViet: true,
  showTranslations: true,
  highlightMode: 'level',
  hiddenHighlightLevels: [],
  darkMode: false,
  lastSyncAt: null,
  geminiApiKey: '',
  geminiApiKeys: [],
  geminiModel: 'auto',
  bookServerUrl: '',
  readerFontSize: 20,
  defaultDeckIdJa: 'ask',
  defaultDeckIdZh: 'ask',
  defaultDeckIdDe: 'ask',
  studySwipeConfig: { ...DEFAULT_STUDY_SWIPE_CONFIG },
  studyTapConfig: { ...DEFAULT_STUDY_TAP_CONFIG },
};

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  pack_id TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  language TEXT NOT NULL,
  script TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at TEXT NOT NULL,
  title TEXT NOT NULL,
  title_vi TEXT NOT NULL,
  level_summary_json TEXT NOT NULL,
  paragraphs_json TEXT NOT NULL,
  paragraph_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  book_id TEXT,
  chapter_index INTEGER,
  content_type TEXT NOT NULL DEFAULT 'news'
);

CREATE INDEX IF NOT EXISTS idx_articles_language ON articles(language);
CREATE INDEX IF NOT EXISTS idx_articles_script ON articles(script);
CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source_id);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC);

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL,
  script TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  chapter_count INTEGER NOT NULL DEFAULT 0,
  last_chapter_id TEXT,
  last_paragraph_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sentence_analyses (
  sentence_key TEXT PRIMARY KEY,
  sentence_text TEXT NOT NULL,
  language TEXT NOT NULL,
  script TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vocab (
  id TEXT PRIMARY KEY,
  lemma TEXT NOT NULL,
  language TEXT NOT NULL,
  reading TEXT NOT NULL,
  simplified TEXT,
  traditional TEXT,
  han_viet TEXT NOT NULL,
  level TEXT,
  pos TEXT NOT NULL,
  meanings_vi_json TEXT NOT NULL,
  meanings_en_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vocab_language ON vocab(language);
CREATE INDEX IF NOT EXISTS idx_vocab_level ON vocab(level);
CREATE INDEX IF NOT EXISTS idx_vocab_lemma ON vocab(lemma);

CREATE TABLE IF NOT EXISTS word_status (
  vocab_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('new', 'learning', 'known')),
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS decks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language TEXT,
  config_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  deck_id TEXT NOT NULL,
  vocab_id TEXT,
  language TEXT NOT NULL,
  script TEXT NOT NULL,
  front_word TEXT NOT NULL,
  simplified TEXT,
  traditional TEXT,
  reading TEXT NOT NULL DEFAULT '',
  han_viet TEXT NOT NULL DEFAULT '',
  level TEXT,
  pos TEXT NOT NULL DEFAULT '',
  meanings_vi_json TEXT NOT NULL DEFAULT '[]',
  meanings_en_json TEXT NOT NULL DEFAULT '[]',
  example_sentence TEXT NOT NULL DEFAULT '',
  example_translation_vi TEXT NOT NULL DEFAULT '',
  source_article_id TEXT,
  source_article_title TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'new',
  step_index INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,
  last_review_at INTEGER,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  suspended INTEGER NOT NULL DEFAULT 0,
  is_leech INTEGER NOT NULL DEFAULT 0,
  interval_days REAL NOT NULL DEFAULT 0,
  ease_factor REAL NOT NULL DEFAULT 2.5,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  scheduled_days REAL NOT NULL DEFAULT 0,
  elapsed_days REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cards_deck ON cards(deck_id);
CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(deck_id, state, due_at);
CREATE INDEX IF NOT EXISTS idx_cards_vocab ON cards(deck_id, vocab_id);

CREATE TABLE IF NOT EXISTS review_logs (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  algorithm TEXT NOT NULL,
  state_before TEXT NOT NULL,
  state_after TEXT NOT NULL,
  interval_before_days REAL NOT NULL,
  interval_after_days REAL NOT NULL,
  ease_before REAL NOT NULL,
  ease_after REAL NOT NULL,
  stability_before REAL NOT NULL,
  stability_after REAL NOT NULL,
  difficulty_before REAL NOT NULL,
  difficulty_after REAL NOT NULL,
  elapsed_days REAL NOT NULL,
  reviewed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_logs_deck_time ON review_logs(deck_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_card ON review_logs(card_id);

CREATE TABLE IF NOT EXISTS synced_packs (
  pack_id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  article_count INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

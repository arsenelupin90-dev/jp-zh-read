// ============================================================
// Locked Shared Data Contract (matches pipeline/manifest/pack)
// ============================================================

export type Language = 'ja' | 'zh' | 'de';
export type ScriptType = 'ja' | 'zh-Hans' | 'zh-Hant' | 'de';
export type SourceId =
  | 'asahi'
  | 'jiji'
  | 'sankei'
  | 'thepaper'
  | 'infzm'
  | 'zaobao'
  | 'udn'
  | string;

export type JLPTLevel = 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
export type HSKLevel =
  | 'HSK1'
  | 'HSK2'
  | 'HSK3'
  | 'HSK4'
  | 'HSK5'
  | 'HSK6'
  | 'HSK7-9';
export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type VocabLevel = JLPTLevel | HSKLevel | CEFRLevel | null;

export interface ManifestPackEntry {
  id: string;
  date: string;
  url: string;
  sha256: string;
  article_count: number;
  size_bytes: number;
  languages: ScriptType[];
}

export interface Manifest {
  schema_version: number;
  updated_at: string;
  packs: ManifestPackEntry[];
}

export interface LevelSummary {
  dominant: VocabLevel | string | null;
  total_leveled?: number;
  counts: Record<string, number>;
  percentages?: Record<string, number>;
}

export interface Token {
  /** Surface text exactly as shown in the article */
  s: string;
  /** Dictionary lemma */
  l: string;
  /** Hiragana reading (ja) or tone-marked pinyin (zh), empty for punctuation */
  r: string;
  /** True if punctuation / whitespace */
  p: boolean;
  /** JLPT / HSK 3.0 level or null */
  lvl: VocabLevel | null;
  /** Key in pack.vocab ("ja:..." or "zh:..."), or null for punctuation */
  vid: string | null;
}

export interface SentenceClause {
  text: string;
  role: string;
  meaning_vi: string;
}

export interface SentenceGrammarPoint {
  pattern: string;
  explanation: string;
  level?: string | null;
}

export interface AiExtractedVocab {
  lemma: string;
  reading?: string;
  han_viet?: string;
  level?: VocabLevel;
  pos?: string;
  meanings_vi: string[];
  meanings_en: string[];
}

export interface SentenceAnalysis {
  reading_full: string;
  translation_vi: string;
  clauses: SentenceClause[];
  grammar_points: SentenceGrammarPoint[];
  vocab_items?: AiExtractedVocab[];
  source: 'offline' | 'ai';
  updated_at?: string;
}

export interface Sentence {
  index: number;
  text: string;
  translation_vi: string;
  tokens: Token[];
  analysis?: SentenceAnalysis | null;
}

export interface Paragraph {
  index: number;
  text: string;
  translation_vi: string;
  sentences: Sentence[];
}

export interface Article {
  id: string;
  source_id: SourceId | string;
  source_name: string;
  language: Language;
  script: ScriptType;
  url: string;
  published_at: string;
  title: string;
  title_vi: string;
  level_summary: LevelSummary;
  paragraphs: Paragraph[];
  /** Cached paragraph count for summary queries that omit paragraphs_json */
  paragraph_count?: number;
  /** Local-only offline reading progress flags */
  is_read?: boolean;
  read_at?: number | null;
  /** Book chapter metadata (optional; defaults to news) */
  book_id?: string | null;
  chapter_index?: number | null;
  content_type?: 'news' | 'book';
}

export interface Book {
  id: string;
  title: string;
  author: string;
  language: Language;
  script: ScriptType;
  description: string;
  chapter_count: number;
  created_at: string;
}

export interface BookWithProgress extends Book {
  last_chapter_id: string | null;
  last_paragraph_index: number;
  read_chapter_count: number;
  imported_chapter_count: number;
  last_chapter_index: number | null;
  last_chapter_title: string | null;
  updated_at: number;
}

export interface BookPack {
  schema_version: number;
  pack_type: 'book';
  generated_at: string;
  book: Book;
  chapters: Article[];
  vocab: Record<string, VocabEntry>;
}

export interface BooksManifestEntry {
  id: string;
  title: string;
  author: string;
  language: Language;
  script: ScriptType;
  chapter_count: number;
  url: string;
  sha256: string;
  size_bytes: number;
}

export interface BooksManifest {
  schema_version: number;
  updated_at: string;
  books: BooksManifestEntry[];
}

export interface BookImportResult {
  ok: boolean;
  bookId?: string;
  title?: string;
  chaptersAdded: number;
  vocabAdded: number;
  error?: string;
}

export interface VocabEntry {
  lemma: string;
  language: Language;
  reading: string;
  simplified: string | null;
  traditional: string | null;
  han_viet: string;
  level: VocabLevel | null;
  pos: string;
  meanings_vi: string[];
  meanings_en: string[];
}

export interface ContentPack {
  schema_version: number;
  pack_id: string;
  generated_at: string;
  articles: Article[];
  vocab: Record<string, VocabEntry>;
}

// ============================================================
// Newspaper Metadata
// ============================================================

export interface NewspaperSourceInfo {
  id: SourceId;
  name: string;
  shortName: string;
  language: Language;
  script: ScriptType;
  labelVi: string;
  url: string;
}

export const NEWSPAPER_SOURCES: NewspaperSourceInfo[] = [
  {
    id: 'asahi',
    name: '朝日新聞',
    shortName: 'Asahi',
    language: 'ja',
    script: 'ja',
    labelVi: 'Nhật Bản',
    url: 'https://www.asahi.com',
  },
  {
    id: 'jiji',
    name: '時事通信',
    shortName: 'Jiji',
    language: 'ja',
    script: 'ja',
    labelVi: 'Nhật Bản',
    url: 'https://www.jiji.com',
  },
  {
    id: 'sankei',
    name: '産経新聞',
    shortName: 'Sankei',
    language: 'ja',
    script: 'ja',
    labelVi: 'Nhật Bản',
    url: 'https://www.sankei.com',
  },
  {
    id: 'thepaper',
    name: '澎湃新闻',
    shortName: 'The Paper',
    language: 'zh',
    script: 'zh-Hans',
    labelVi: 'Giản thể',
    url: 'https://www.thepaper.cn',
  },
  {
    id: 'infzm',
    name: '南方周末',
    shortName: 'Infzm',
    language: 'zh',
    script: 'zh-Hans',
    labelVi: 'Giản thể',
    url: 'https://www.infzm.com',
  },
  {
    id: 'zaobao',
    name: '联合早报',
    shortName: 'Zaobao',
    language: 'zh',
    script: 'zh-Hans',
    labelVi: 'Giản thể',
    url: 'https://www.zaobao.com.sg',
  },
  {
    id: 'udn',
    name: '联合报',
    shortName: 'UDN',
    language: 'zh',
    script: 'zh-Hant',
    labelVi: 'Phồn thể',
    url: 'https://udn.com',
  },
];

// ============================================================
// Word Status & Vocabulary Queries
// ============================================================

export type WordStatus = 'new' | 'learning' | 'known';

export interface VocabWithStatus extends VocabEntry {
  id: string;
  status: WordStatus;
  updatedAt: number | null;
}

export interface ArticleFilter {
  language?: Language;
  script?: ScriptType;
  sourceId?: string;
  search?: string;
  limit?: number;
  readStatus?: 'all' | 'read' | 'unread';
  date?: string;
  contentType?: 'news' | 'book' | 'all';
}

export interface VocabFilter {
  language?: Language;
  level?: VocabLevel;
  status?: WordStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

// ============================================================
// Anki SRS Types (SM-2 + FSRS-4.5/5)
// ============================================================

export type SRSAlgorithm = 'fsrs' | 'sm2';
export type CardState = 'new' | 'learning' | 'review' | 'relearning';
/** 1 = Again (Lại), 2 = Hard (Khó), 3 = Good (Tốt), 4 = Easy (Dễ) */
export type ReviewRating = 1 | 2 | 3 | 4;

export interface DeckConfig {
  algorithm: SRSAlgorithm;
  newCardsPerDay: number;
  maxReviewsPerDay: number;
  /** Learning steps in minutes, e.g. [1, 10] */
  learningSteps: number[];
  /** Relearning steps in minutes, e.g. [10] */
  relearningSteps: number[];
  graduatingIntervalDays: number;
  easyIntervalDays: number;
  startingEase: number;
  easyBonus: number;
  hardIntervalMultiplier: number;
  intervalModifier: number;
  minIntervalDays: number;
  maxIntervalDays: number;
  lapseNewIntervalMultiplier: number;
  leechThreshold: number;
  /** FSRS target retention in range [0.70, 0.97] */
  desiredRetention: number;
  /** Optional custom FSRS weights (17 for FSRS-4.5, 19 for FSRS-5) */
  fsrsWeights?: number[];
  /** Auto-play word audio when card front appears */
  autoPlayFrontAudio?: boolean;
  /** Auto-play example/word audio when flipping to back answer */
  autoPlayBackAudio?: boolean;
}

export interface Deck {
  id: string;
  name: string;
  description: string;
  language: Language | null;
  config: DeckConfig;
  createdAt: number;
  updatedAt: number;
}

export interface DeckWithStats extends Deck {
  newDue: number;
  learningDue: number;
  reviewDue: number;
  totalDue: number;
  totalCards: number;
  suspendedCount: number;
  newStudiedToday: number;
  reviewsDoneToday: number;
}

export interface Card {
  id: string;
  deckId: string;
  vocabId: string | null;
  language: Language;
  script: ScriptType;

  // Card content
  frontWord: string;
  simplified: string | null;
  traditional: string | null;
  reading: string;
  hanViet: string;
  level: VocabLevel | string | null;
  pos: string;
  meaningsVi: string[];
  meaningsEn: string[];
  exampleSentence: string;
  exampleTranslationVi: string;
  sourceArticleId: string | null;
  sourceArticleTitle: string;

  // Scheduling state (unified + both SM-2 and FSRS persisted)
  state: CardState;
  stepIndex: number;
  dueAt: number;
  lastReviewAt: number | null;
  reps: number;
  lapses: number;
  suspended: boolean;
  isLeech: boolean;

  // SM-2 state
  intervalDays: number;
  easeFactor: number;

  // FSRS state
  stability: number;
  difficulty: number;
  scheduledDays: number;
  elapsedDays: number;

  createdAt: number;
  updatedAt: number;
}

export interface CreateCardInput {
  deckId: string;
  vocabId?: string | null;
  language: Language;
  script?: ScriptType;
  frontWord: string;
  simplified?: string | null;
  traditional?: string | null;
  reading?: string;
  hanViet?: string;
  level?: VocabLevel | string | null;
  pos?: string;
  meaningsVi?: string[];
  meaningsEn?: string[];
  exampleSentence?: string;
  exampleTranslationVi?: string;
  sourceArticleId?: string | null;
  sourceArticleTitle?: string;
}

export interface UpdateCardContentInput {
  frontWord?: string;
  reading?: string;
  hanViet?: string;
  simplified?: string | null;
  traditional?: string | null;
  level?: VocabLevel | string | null;
  pos?: string;
  meaningsVi?: string[];
  meaningsEn?: string[];
  exampleSentence?: string;
  exampleTranslationVi?: string;
  suspended?: boolean;
}

export type StudySwipeAction =
  | 'none'
  | 'reveal'
  | 'again'
  | 'hard'
  | 'good'
  | 'easy'
  | 'speak';

export type StudySwipeDirection = 'left' | 'right' | 'up' | 'down';

export interface StudySwipeConfig {
  enabled: boolean;
  frontLeft: StudySwipeAction;
  frontRight: StudySwipeAction;
  frontUp: StudySwipeAction;
  frontDown: StudySwipeAction;
  backLeft: StudySwipeAction;
  backRight: StudySwipeAction;
  backUp: StudySwipeAction;
  backDown: StudySwipeAction;
}

export interface StudyTapConfig {
  tapFrontToReveal: boolean;
  tapBackEnabled: boolean;
  backTapLeft: StudySwipeAction;
  backTapCenter: StudySwipeAction;
  backTapRight: StudySwipeAction;
}

export interface ReviewLog {
  id: string;
  cardId: string;
  deckId: string;
  rating: ReviewRating;
  algorithm: SRSAlgorithm;
  stateBefore: CardState;
  stateAfter: CardState;
  intervalBeforeDays: number;
  intervalAfterDays: number;
  easeBefore: number;
  easeAfter: number;
  stabilityBefore: number;
  stabilityAfter: number;
  difficultyBefore: number;
  difficultyAfter: number;
  elapsedDays: number;
  reviewedAt: number;
}

export interface IntervalPreviewItem {
  rating: ReviewRating;
  state: CardState;
  intervalDays: number;
  intervalMinutes: number;
  intervalLabel: string;
  nextDueAt: number;
}

export type IntervalPreview = Record<ReviewRating, IntervalPreviewItem>;

export interface ReviewOutcome {
  card: Card;
  log: ReviewLog;
  wasLeech: boolean;
  nextIntervalLabel: string;
}

export interface StudyQueueStats {
  newRemaining: number;
  learningDue: number;
  reviewRemaining: number;
  totalDue: number;
  newStudiedToday: number;
  reviewsDoneToday: number;
}

export interface StudyQueueResult {
  cards: Card[];
  stats: StudyQueueStats;
}

// ============================================================
// Settings, Sync & Storage Stats
// ============================================================

export type HighlightMode = 'off' | 'level' | 'status';

export interface GeminiApiKeyEntry {
  id: string;
  label: string;
  key: string;
}

export interface AppSettings {
  feedUrl: string;
  autoSync: boolean;
  defaultTtsRate: number;
  showFuriganaPinyin: boolean;
  showHanViet: boolean;
  showTranslations: boolean;
  highlightMode: HighlightMode;
  hiddenHighlightLevels: string[];
  darkMode: boolean;
  lastSyncAt: string | null;
  geminiApiKey: string;
  geminiApiKeys: GeminiApiKeyEntry[];
  geminiModel: string;
  bookServerUrl: string;
  readerFontSize: number;
  defaultDeckIdJa: string;
  defaultDeckIdZh: string;
  defaultDeckIdDe: string;
  studySwipeConfig: StudySwipeConfig;
  studyTapConfig: StudyTapConfig;
}

export interface SyncedPackRecord {
  packId: string;
  date: string;
  sha256: string;
  articleCount: number;
  sizeBytes: number;
  syncedAt: string;
}

export interface SyncResult {
  ok: boolean;
  packsDownloaded: number;
  articlesAdded: number;
  vocabAdded: number;
  skippedPacks: number;
  error?: string;
  updatedAt: string;
}

export interface StorageStats {
  articleCount: number;
  bookCount: number;
  vocabCount: number;
  deckCount: number;
  cardCount: number;
  reviewLogCount: number;
  syncedPackCount: number;
  lastSyncAt: string | null;
}

// ============================================================
// Database & Codec Abstraction Interfaces
// ============================================================

export interface SqlRunResult {
  changes: number;
  lastInsertRowId?: number;
}

export interface DatabaseAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<SqlRunResult>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
  withTransactionAsync<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * Abstraction for creating/reading raw SQLite binary files (collection.anki2)
 * so .apkg export/import runs on both expo-sqlite (device) and sql.js (Jest).
 */
export interface SqliteFileCodec {
  createDatabase(
    build: (adapter: DatabaseAdapter) => Promise<void>
  ): Promise<Uint8Array>;
  readDatabase<T>(
    bytes: Uint8Array,
    read: (adapter: DatabaseAdapter) => Promise<T>
  ): Promise<T>;
}

// ============================================================
// TTS Types
// ============================================================

export type TTSLanguageTag = 'ja-JP' | 'zh-CN' | 'zh-TW' | 'de-DE';

export interface TTSPlayerState {
  isPlaying: boolean;
  isPaused: boolean;
  currentIndex: number;
  totalSentences: number;
  rate: number;
  repeatAll: boolean;
}

export interface TTSPlayerOptions {
  startIndex?: number;
  rate?: number;
  title?: string;
  repeatAll?: boolean;
  onSentenceChange?: (index: number) => void;
  onStateChange?: (state: TTSPlayerState) => void;
  onComplete?: () => void;
  onError?: (error: unknown) => void;
}

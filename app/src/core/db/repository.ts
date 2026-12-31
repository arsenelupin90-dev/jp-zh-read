import {
  AiExtractedVocab,
  AppSettings,
  Article,
  ArticleFilter,
  BookPack,
  BookWithProgress,
  Card,
  CardState,
  ContentPack,
  CreateCardInput,
  DatabaseAdapter,
  Deck,
  DeckConfig,
  DeckWithStats,
  GeminiApiKeyEntry,
  Language,
  LevelSummary,
  Paragraph,
  ReviewLog,
  ReviewOutcome,
  ReviewRating,
  ScriptType,
  SentenceAnalysis,
  StorageStats,
  StudyQueueResult,
  StudySwipeAction,
  StudySwipeConfig,
  StudyTapConfig,
  SyncedPackRecord,
  UpdateCardContentInput,
  VocabEntry,
  VocabFilter,
  VocabLevel,
  VocabWithStatus,
  WordStatus,
} from '../types';
import { DEFAULT_DECK_CONFIG } from '../srs/sm2';
import {
  buildStudyQueue,
  createEmptyCard,
  getStartOfLocalDay,
  getStudyQueueStats,
  reviewCard,
} from '../srs/scheduler';
import {
  DEFAULT_DECK_IDS,
  DEFAULT_SETTINGS,
  DEFAULT_STUDY_SWIPE_CONFIG,
  DEFAULT_STUDY_TAP_CONFIG,
  SCHEMA_SQL,
} from './schema';

const VOCAB_DIGIT_RE = /[0-9０-９]/;
const VOCAB_CJK_KANA_RE =
  /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const VOCAB_GERMAN_LATIN_RE = /[A-Za-zÄÖÜäöüß]/;
const SEEDED_DE_DECK_FLAG = 'seeded_de_deck_v1';

function normalizeGeminiApiKeyEntries(raw: unknown): GeminiApiKeyEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: GeminiApiKeyEntry[] = [];
  const seenKeys = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === 'string' ? obj.key.trim() : '';
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `key_${out.length + 1}_${key.slice(-4)}`;
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim()
        : `Key ${out.length + 1}`;
    out.push({ id, label, key });
  }
  return out;
}

function mergeUniqueStrings(existing: string[], incoming: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of [existing, incoming]) {
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(trimmed);
    }
  }
  return out;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const ARTICLE_SUMMARY_COLUMNS =
  'id, source_id, source_name, language, script, url, published_at, title, title_vi, level_summary_json, paragraph_count, is_read, read_at, book_id, chapter_index, content_type';

function rowToArticle(row: Record<string, unknown>): Article {
  const rawType = row.content_type ? String(row.content_type) : 'news';
  const rawParas = row.paragraphs_json as string | undefined;
  const paragraphs = rawParas ? safeJsonParse<Paragraph[]>(rawParas, []) : [];
  const paragraphCount =
    row.paragraph_count !== undefined && row.paragraph_count !== null
      ? Number(row.paragraph_count)
      : paragraphs.length;
  return {
    id: String(row.id),
    source_id: String(row.source_id),
    source_name: String(row.source_name),
    language: String(row.language) as Language,
    script: String(row.script) as ScriptType,
    url: String(row.url),
    published_at: String(row.published_at),
    title: String(row.title),
    title_vi: String(row.title_vi),
    level_summary: safeJsonParse<LevelSummary>(
      row.level_summary_json as string,
      { dominant: null, counts: {} }
    ),
    paragraphs,
    paragraph_count: paragraphCount,
    is_read: Boolean(Number(row.is_read ?? 0)),
    read_at:
      row.read_at !== null && row.read_at !== undefined
        ? Number(row.read_at)
        : null,
    book_id: row.book_id ? String(row.book_id) : null,
    chapter_index:
      row.chapter_index !== null && row.chapter_index !== undefined
        ? Number(row.chapter_index)
        : null,
    content_type: rawType === 'book' ? 'book' : 'news',
  };
}

function rowToDeck(row: Record<string, unknown>): Deck {
  const parsed = safeJsonParse<Partial<DeckConfig>>(
    row.config_json as string,
    {}
  );
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    language: (row.language as Language | null) ?? null,
    config: { ...DEFAULT_DECK_CONFIG, ...parsed },
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function rowToCard(row: Record<string, unknown>): Card {
  return {
    id: String(row.id),
    deckId: String(row.deck_id),
    vocabId: row.vocab_id ? String(row.vocab_id) : null,
    language: String(row.language) as Language,
    script: String(row.script) as ScriptType,
    frontWord: String(row.front_word),
    simplified: row.simplified ? String(row.simplified) : null,
    traditional: row.traditional ? String(row.traditional) : null,
    reading: String(row.reading ?? ''),
    hanViet: String(row.han_viet ?? ''),
    level: row.level ? String(row.level) : null,
    pos: String(row.pos ?? ''),
    meaningsVi: safeJsonParse<string[]>(row.meanings_vi_json as string, []),
    meaningsEn: safeJsonParse<string[]>(row.meanings_en_json as string, []),
    exampleSentence: String(row.example_sentence ?? ''),
    exampleTranslationVi: String(row.example_translation_vi ?? ''),
    sourceArticleId: row.source_article_id
      ? String(row.source_article_id)
      : null,
    sourceArticleTitle: String(row.source_article_title ?? ''),
    state: String(row.state) as CardState,
    stepIndex: Number(row.step_index ?? 0),
    dueAt: Number(row.due_at),
    lastReviewAt:
      row.last_review_at !== null && row.last_review_at !== undefined
        ? Number(row.last_review_at)
        : null,
    reps: Number(row.reps ?? 0),
    lapses: Number(row.lapses ?? 0),
    suspended: Boolean(Number(row.suspended ?? 0)),
    isLeech: Boolean(Number(row.is_leech ?? 0)),
    intervalDays: Number(row.interval_days ?? 0),
    easeFactor: Number(row.ease_factor ?? DEFAULT_DECK_CONFIG.startingEase),
    stability: Number(row.stability ?? 0),
    difficulty: Number(row.difficulty ?? 0),
    scheduledDays: Number(row.scheduled_days ?? 0),
    elapsedDays: Number(row.elapsed_days ?? 0),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function rowToReviewLog(row: Record<string, unknown>): ReviewLog {
  return {
    id: String(row.id),
    cardId: String(row.card_id),
    deckId: String(row.deck_id),
    rating: Number(row.rating) as ReviewRating,
    algorithm: String(row.algorithm) as 'fsrs' | 'sm2',
    stateBefore: String(row.state_before) as CardState,
    stateAfter: String(row.state_after) as CardState,
    intervalBeforeDays: Number(row.interval_before_days ?? 0),
    intervalAfterDays: Number(row.interval_after_days ?? 0),
    easeBefore: Number(row.ease_before ?? 2.5),
    easeAfter: Number(row.ease_after ?? 2.5),
    stabilityBefore: Number(row.stability_before ?? 0),
    stabilityAfter: Number(row.stability_after ?? 0),
    difficultyBefore: Number(row.difficulty_before ?? 0),
    difficultyAfter: Number(row.difficulty_after ?? 0),
    elapsedDays: Number(row.elapsed_days ?? 0),
    reviewedAt: Number(row.reviewed_at),
  };
}

export class AppRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  async initialize(
    seedPack?: ContentPack
  ): Promise<{ seeded: boolean }> {
    await this.db.execAsync(SCHEMA_SQL);
    await this.ensureArticleReadColumns();
    await this.ensureDefaultDecks();

    let seeded = false;
    if (seedPack) {
      const countRow = await this.db.getFirstAsync<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM articles WHERE content_type = 'news'"
      );
      if ((countRow?.cnt ?? 0) === 0) {
        await this.upsertContentPack(seedPack, {
          date: seedPack.pack_id.replace(/^pack_/, ''),
          sha256: 'seed',
          sizeBytes: 0,
        });
        await this.seedStarterFlashcards(seedPack);
        seeded = true;
      }
    }

    return { seeded };
  }

  private async ensureArticleReadColumns(): Promise<void> {
    const cols = await this.db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(articles)'
    );
    const names = new Set(cols.map((c) => String(c.name)));
    if (!names.has('is_read')) {
      await this.db.execAsync(
        'ALTER TABLE articles ADD COLUMN is_read INTEGER NOT NULL DEFAULT 0'
      );
    }
    if (!names.has('read_at')) {
      await this.db.execAsync(
        'ALTER TABLE articles ADD COLUMN read_at INTEGER'
      );
    }
    if (!names.has('book_id')) {
      await this.db.execAsync(
        'ALTER TABLE articles ADD COLUMN book_id TEXT'
      );
    }
    if (!names.has('chapter_index')) {
      await this.db.execAsync(
        'ALTER TABLE articles ADD COLUMN chapter_index INTEGER'
      );
    }
    if (!names.has('content_type')) {
      await this.db.execAsync(
        "ALTER TABLE articles ADD COLUMN content_type TEXT NOT NULL DEFAULT 'news'"
      );
    }
    if (!names.has('paragraph_count')) {
      await this.db.execAsync(
        'ALTER TABLE articles ADD COLUMN paragraph_count INTEGER NOT NULL DEFAULT 0'
      );
    }
    const staleRows = await this.db.getAllAsync<{
      id: string;
      paragraphs_json: string;
    }>(
      'SELECT id, paragraphs_json FROM articles WHERE paragraph_count = 0 AND length(paragraphs_json) > 2'
    );
    if (staleRows.length > 0) {
      await this.db.withTransactionAsync(async () => {
        for (const r of staleRows) {
          const parsed = safeJsonParse<Paragraph[]>(r.paragraphs_json, []);
          const count = Array.isArray(parsed) ? parsed.length : 0;
          if (count > 0) {
            await this.db.runAsync(
              'UPDATE articles SET paragraph_count = ? WHERE id = ?',
              [count, String(r.id)]
            );
          }
        }
      });
    }
    await this.db.execAsync(
      'CREATE INDEX IF NOT EXISTS idx_articles_book ON articles(book_id, chapter_index)'
    );
    await this.db.execAsync(
      'CREATE INDEX IF NOT EXISTS idx_articles_content_type ON articles(content_type)'
    );
  }

  private async ensureDefaultDecks(): Promise<void> {
    const existing = await this.db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM decks'
    );
    const hasAnyDecks = (existing?.cnt ?? 0) > 0;
    const now = Date.now();

    if (!hasAnyDecks) {
      await this.db.runAsync(
        `INSERT OR IGNORE INTO decks (id, name, description, language, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          DEFAULT_DECK_IDS.JAPANESE,
          'Tiếng Nhật',
          'Từ vựng báo Nhật (JLPT N5–N1, Furigana & Hán-Việt)',
          'ja',
          JSON.stringify(DEFAULT_DECK_CONFIG),
          now,
          now,
        ]
      );
      await this.db.runAsync(
        `INSERT OR IGNORE INTO decks (id, name, description, language, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          DEFAULT_DECK_IDS.CHINESE,
          'Tiếng Trung',
          'Từ vựng báo Trung Giản & Phồn thể (HSK 3.0, Pinyin & Hán-Việt)',
          'zh',
          JSON.stringify(DEFAULT_DECK_CONFIG),
          now + 1,
          now + 1,
        ]
      );
      await this.db.runAsync(
        `INSERT OR IGNORE INTO decks (id, name, description, language, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          DEFAULT_DECK_IDS.GERMAN,
          'Tiếng Đức',
          'Từ vựng báo & sách Tiếng Đức (CEFR A1–C2)',
          'de',
          JSON.stringify(DEFAULT_DECK_CONFIG),
          now + 2,
          now + 2,
        ]
      );
      await this.db.runAsync(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [SEEDED_DE_DECK_FLAG, 'true']
      );
      return;
    }

    const seededDeFlag = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      [SEEDED_DE_DECK_FLAG]
    );
    if (!seededDeFlag) {
      await this.db.runAsync(
        `INSERT OR IGNORE INTO decks (id, name, description, language, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          DEFAULT_DECK_IDS.GERMAN,
          'Tiếng Đức',
          'Từ vựng báo & sách Tiếng Đức (CEFR A1–C2)',
          'de',
          JSON.stringify(DEFAULT_DECK_CONFIG),
          now,
          now,
        ]
      );
      await this.db.runAsync(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [SEEDED_DE_DECK_FLAG, 'true']
      );
    }
  }

  private async seedStarterFlashcards(pack: ContentPack): Promise<void> {
    const cardCount = await this.db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM cards'
    );
    if ((cardCount?.cnt ?? 0) > 0) return;

    const picked = new Set<string>();
    let jaCount = 0;
    let zhCount = 0;

    for (const article of pack.articles) {
      const targetDeckId =
        article.language === 'ja'
          ? DEFAULT_DECK_IDS.JAPANESE
          : DEFAULT_DECK_IDS.CHINESE;
      for (const p of article.paragraphs) {
        for (const s of p.sentences) {
          for (const t of s.tokens) {
            if (t.p || !t.vid || picked.has(t.vid)) continue;
            const vocab = pack.vocab[t.vid];
            if (!vocab) continue;
            if (article.language === 'ja' && jaCount >= 4) continue;
            if (article.language === 'zh' && zhCount >= 4) continue;
            if (!vocab.meanings_vi.length && !vocab.meanings_en.length) continue;

            picked.add(t.vid);
            await this.createCardFromVocab(targetDeckId, t.vid, vocab, {
              script: article.script,
              exampleSentence: s.text,
              exampleTranslationVi: s.translation_vi,
              sourceArticleId: article.id,
              sourceArticleTitle: `${article.source_name} — ${article.title}`,
            });
            if (article.language === 'ja') jaCount += 1;
            else zhCount += 1;
          }
        }
      }
    }
  }

  // ============================================================
  // Content Pack Ingestion
  // ============================================================

  async upsertContentPack(
    pack: ContentPack,
    meta?: { date?: string; sha256?: string; sizeBytes?: number }
  ): Promise<{ articlesAdded: number; vocabAdded: number }> {
    const now = Date.now();
    let articlesAdded = 0;
    let vocabAdded = 0;

    await this.db.withTransactionAsync(async () => {
      for (const article of pack.articles) {
        const paragraphs = article.paragraphs ?? [];
        const res = await this.db.runAsync(
          `INSERT INTO articles (
            id, pack_id, source_id, source_name, language, script, url,
            published_at, title, title_vi, level_summary_json, paragraphs_json, paragraph_count, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            pack_id = excluded.pack_id,
            source_name = excluded.source_name,
            title = excluded.title,
            title_vi = excluded.title_vi,
            level_summary_json = excluded.level_summary_json,
            paragraphs_json = excluded.paragraphs_json,
            paragraph_count = excluded.paragraph_count`,
          [
            article.id,
            pack.pack_id,
            article.source_id,
            article.source_name,
            article.language,
            article.script,
            article.url,
            article.published_at,
            article.title,
            article.title_vi,
            JSON.stringify(article.level_summary ?? { dominant: null, counts: {} }),
            JSON.stringify(paragraphs),
            paragraphs.length,
            now,
          ]
        );
        if (res.changes > 0) articlesAdded += 1;
      }

      for (const [vid, entry] of Object.entries(pack.vocab ?? {})) {
        const res = await this.db.runAsync(
          `INSERT INTO vocab (
            id, lemma, language, reading, simplified, traditional,
            han_viet, level, pos, meanings_vi_json, meanings_en_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            reading = CASE WHEN excluded.reading <> '' THEN excluded.reading ELSE vocab.reading END,
            simplified = COALESCE(excluded.simplified, vocab.simplified),
            traditional = COALESCE(excluded.traditional, vocab.traditional),
            han_viet = CASE WHEN excluded.han_viet <> '' THEN excluded.han_viet ELSE vocab.han_viet END,
            level = COALESCE(excluded.level, vocab.level),
            pos = CASE WHEN excluded.pos <> '' THEN excluded.pos ELSE vocab.pos END,
            meanings_vi_json = CASE WHEN excluded.meanings_vi_json <> '[]' THEN excluded.meanings_vi_json ELSE vocab.meanings_vi_json END,
            meanings_en_json = CASE WHEN excluded.meanings_en_json <> '[]' THEN excluded.meanings_en_json ELSE vocab.meanings_en_json END`,
          [
            vid,
            entry.lemma,
            entry.language,
            entry.reading ?? '',
            entry.simplified ?? null,
            entry.traditional ?? null,
            entry.han_viet ?? '',
            entry.level ?? null,
            entry.pos ?? '',
            JSON.stringify(entry.meanings_vi ?? []),
            JSON.stringify(entry.meanings_en ?? []),
          ]
        );
        if (res.changes > 0) vocabAdded += 1;
      }

      await this.db.runAsync(
        `INSERT INTO synced_packs (pack_id, date, sha256, article_count, size_bytes, synced_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(pack_id) DO UPDATE SET
           sha256 = excluded.sha256,
           article_count = excluded.article_count,
           size_bytes = excluded.size_bytes,
           synced_at = excluded.synced_at`,
        [
          pack.pack_id,
          meta?.date ?? pack.pack_id.replace(/^pack_/, ''),
          meta?.sha256 ?? '',
          pack.articles.length,
          meta?.sizeBytes ?? 0,
          new Date(now).toISOString(),
        ]
      );
    });

    return { articlesAdded, vocabAdded };
  }

  async getSyncedPacks(): Promise<SyncedPackRecord[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM synced_packs ORDER BY date DESC'
    );
    return rows.map((r) => ({
      packId: String(r.pack_id),
      date: String(r.date),
      sha256: String(r.sha256),
      articleCount: Number(r.article_count),
      sizeBytes: Number(r.size_bytes),
      syncedAt: String(r.synced_at),
    }));
  }

  async hasSyncedPack(packId: string, sha256?: string): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ pack_id: string; sha256: string }>(
      'SELECT pack_id, sha256 FROM synced_packs WHERE pack_id = ?',
      [packId]
    );
    if (!row) return false;
    if (sha256 && row.sha256 && row.sha256 !== sha256) return false;
    return true;
  }

  // ============================================================
  // Articles
  // ============================================================

  private buildArticleFilterQuery(filter?: ArticleFilter): {
    where: string;
    params: unknown[];
    limitSql: string;
  } {
    const clauses: string[] = [];
    const params: unknown[] = [];

    const contentType = filter?.contentType ?? 'news';
    if (contentType === 'news') {
      clauses.push("content_type = 'news'");
    } else if (contentType === 'book') {
      clauses.push("content_type = 'book'");
    }

    if (filter?.language) {
      clauses.push('language = ?');
      params.push(filter.language);
    }
    if (filter?.script) {
      clauses.push('script = ?');
      params.push(filter.script);
    }
    if (filter?.sourceId) {
      clauses.push('source_id = ?');
      params.push(filter.sourceId);
    }
    if (filter?.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      clauses.push('(title LIKE ? OR title_vi LIKE ? OR source_name LIKE ?)');
      params.push(q, q, q);
    }
    if (filter?.readStatus === 'read') {
      clauses.push('is_read = 1');
    } else if (filter?.readStatus === 'unread') {
      clauses.push('is_read = 0');
    }
    if (filter?.date && filter.date.trim()) {
      clauses.push('substr(published_at, 1, 10) = ?');
      params.push(filter.date.trim());
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = filter?.limit ? `LIMIT ${Math.max(1, Math.floor(filter.limit))}` : '';
    return { where, params, limitSql };
  }

  async getArticles(filter?: ArticleFilter): Promise<Article[]> {
    const { where, params, limitSql } = this.buildArticleFilterQuery(filter);
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM articles ${where} ORDER BY published_at DESC ${limitSql}`,
      params
    );
    return rows.map(rowToArticle);
  }

  async getArticleSummaries(filter?: ArticleFilter): Promise<Article[]> {
    const { where, params, limitSql } = this.buildArticleFilterQuery(filter);
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT ${ARTICLE_SUMMARY_COLUMNS} FROM articles ${where} ORDER BY published_at DESC ${limitSql}`,
      params
    );
    return rows.map(rowToArticle);
  }

  async getAvailableArticleDates(): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ d: string }>(
      `SELECT DISTINCT substr(published_at, 1, 10) AS d
       FROM articles
       WHERE content_type = 'news' AND published_at IS NOT NULL AND length(published_at) >= 10
       ORDER BY d DESC`
    );
    return rows
      .map((r) => String(r.d))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  }

  async getArticleById(id: string): Promise<Article | null> {
    const row = await this.db.getFirstAsync<Record<string, unknown>>(
      'SELECT * FROM articles WHERE id = ?',
      [id]
    );
    return row ? rowToArticle(row) : null;
  }

  async setArticleRead(articleId: string, isRead: boolean): Promise<void> {
    const readAt = isRead ? Date.now() : null;
    await this.db.runAsync(
      'UPDATE articles SET is_read = ?, read_at = ? WHERE id = ?',
      [isRead ? 1 : 0, readAt, articleId]
    );
  }

  // ============================================================
  // Books & Chapters
  // ============================================================

  async upsertBookPack(
    pack: BookPack
  ): Promise<{ bookId: string; chaptersAdded: number; vocabAdded: number }> {
    const now = Date.now();
    const book = pack.book;
    let chaptersAdded = 0;
    let vocabAdded = 0;

    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        `INSERT INTO books (
          id, title, author, language, script, description, chapter_count,
          last_chapter_id, last_paragraph_index, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          author = excluded.author,
          language = excluded.language,
          script = excluded.script,
          description = excluded.description,
          chapter_count = excluded.chapter_count,
          updated_at = excluded.updated_at`,
        [
          book.id,
          book.title,
          book.author ?? '',
          book.language,
          book.script,
          book.description ?? '',
          book.chapter_count || pack.chapters.length,
          book.created_at || new Date(now).toISOString(),
          now,
        ]
      );

      for (let i = 0; i < pack.chapters.length; i += 1) {
        const ch = pack.chapters[i];
        const paragraphs = ch.paragraphs ?? [];
        const chapterIndex =
          typeof ch.chapter_index === 'number' && Number.isFinite(ch.chapter_index)
            ? ch.chapter_index
            : i + 1;
        const res = await this.db.runAsync(
          `INSERT INTO articles (
            id, pack_id, source_id, source_name, language, script, url,
            published_at, title, title_vi, level_summary_json, paragraphs_json,
            paragraph_count, created_at, book_id, chapter_index, content_type
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'book')
          ON CONFLICT(id) DO UPDATE SET
            pack_id = excluded.pack_id,
            source_name = excluded.source_name,
            title = excluded.title,
            title_vi = excluded.title_vi,
            level_summary_json = excluded.level_summary_json,
            paragraphs_json = excluded.paragraphs_json,
            paragraph_count = excluded.paragraph_count,
            book_id = excluded.book_id,
            chapter_index = excluded.chapter_index,
            content_type = 'book'`,
          [
            ch.id,
            `book:${book.id}`,
            ch.source_id || `book_${book.id}`,
            ch.source_name || book.title,
            ch.language || book.language,
            ch.script || book.script,
            ch.url ?? '',
            ch.published_at || new Date(now).toISOString(),
            ch.title,
            ch.title_vi ?? '',
            JSON.stringify(ch.level_summary ?? { dominant: null, counts: {} }),
            JSON.stringify(paragraphs),
            paragraphs.length,
            now,
            book.id,
            chapterIndex,
          ]
        );
        if (res.changes > 0) chaptersAdded += 1;
      }

      for (const [vid, entry] of Object.entries(pack.vocab ?? {})) {
        const res = await this.db.runAsync(
          `INSERT INTO vocab (
            id, lemma, language, reading, simplified, traditional,
            han_viet, level, pos, meanings_vi_json, meanings_en_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            reading = CASE WHEN excluded.reading <> '' THEN excluded.reading ELSE vocab.reading END,
            simplified = COALESCE(excluded.simplified, vocab.simplified),
            traditional = COALESCE(excluded.traditional, vocab.traditional),
            han_viet = CASE WHEN excluded.han_viet <> '' THEN excluded.han_viet ELSE vocab.han_viet END,
            level = COALESCE(excluded.level, vocab.level),
            pos = CASE WHEN excluded.pos <> '' THEN excluded.pos ELSE vocab.pos END,
            meanings_vi_json = CASE WHEN excluded.meanings_vi_json <> '[]' THEN excluded.meanings_vi_json ELSE vocab.meanings_vi_json END,
            meanings_en_json = CASE WHEN excluded.meanings_en_json <> '[]' THEN excluded.meanings_en_json ELSE vocab.meanings_en_json END`,
          [
            vid,
            entry.lemma,
            entry.language,
            entry.reading ?? '',
            entry.simplified ?? null,
            entry.traditional ?? null,
            entry.han_viet ?? '',
            entry.level ?? null,
            entry.pos ?? '',
            JSON.stringify(entry.meanings_vi ?? []),
            JSON.stringify(entry.meanings_en ?? []),
          ]
        );
        if (res.changes > 0) vocabAdded += 1;
      }
    });

    return { bookId: book.id, chaptersAdded, vocabAdded };
  }

  private rowToBookWithProgress(row: Record<string, unknown>): BookWithProgress {
    const importedCount = Number(row.imported_chapter_count ?? 0);
    const declaredCount = Number(row.chapter_count ?? 0);
    return {
      id: String(row.id),
      title: String(row.title),
      author: String(row.author ?? ''),
      language: String(row.language) as Language,
      script: String(row.script) as ScriptType,
      description: String(row.description ?? ''),
      chapter_count: Math.max(declaredCount, importedCount),
      created_at: String(row.created_at ?? ''),
      last_chapter_id: row.last_chapter_id ? String(row.last_chapter_id) : null,
      last_paragraph_index: Number(row.last_paragraph_index ?? 0),
      read_chapter_count: Number(row.read_chapter_count ?? 0),
      imported_chapter_count: importedCount,
      last_chapter_index:
        row.last_chapter_index !== null && row.last_chapter_index !== undefined
          ? Number(row.last_chapter_index)
          : null,
      last_chapter_title: row.last_chapter_title
        ? String(row.last_chapter_title)
        : null,
      updated_at: Number(row.updated_at ?? 0),
    };
  }

  async getBooksWithProgress(language?: Language): Promise<BookWithProgress[]> {
    const where = language ? 'WHERE b.language = ?' : '';
    const params = language ? [language] : [];
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT
        b.*,
        (SELECT COUNT(*) FROM articles a WHERE a.book_id = b.id AND a.content_type = 'book') AS imported_chapter_count,
        (SELECT COUNT(*) FROM articles a WHERE a.book_id = b.id AND a.content_type = 'book' AND a.is_read = 1) AS read_chapter_count,
        (SELECT a.chapter_index FROM articles a WHERE a.id = b.last_chapter_id LIMIT 1) AS last_chapter_index,
        (SELECT a.title FROM articles a WHERE a.id = b.last_chapter_id LIMIT 1) AS last_chapter_title
      FROM books b
      ${where}
      ORDER BY b.updated_at DESC`,
      params
    );
    return rows.map((r) => this.rowToBookWithProgress(r));
  }

  async getBookById(bookId: string): Promise<BookWithProgress | null> {
    const row = await this.db.getFirstAsync<Record<string, unknown>>(
      `SELECT
        b.*,
        (SELECT COUNT(*) FROM articles a WHERE a.book_id = b.id AND a.content_type = 'book') AS imported_chapter_count,
        (SELECT COUNT(*) FROM articles a WHERE a.book_id = b.id AND a.content_type = 'book' AND a.is_read = 1) AS read_chapter_count,
        (SELECT a.chapter_index FROM articles a WHERE a.id = b.last_chapter_id LIMIT 1) AS last_chapter_index,
        (SELECT a.title FROM articles a WHERE a.id = b.last_chapter_id LIMIT 1) AS last_chapter_title
      FROM books b
      WHERE b.id = ?
      LIMIT 1`,
      [bookId]
    );
    return row ? this.rowToBookWithProgress(row) : null;
  }

  async getBookChapters(bookId: string): Promise<Article[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM articles
       WHERE book_id = ? AND content_type = 'book'
       ORDER BY COALESCE(chapter_index, 0) ASC, published_at ASC, id ASC`,
      [bookId]
    );
    return rows.map(rowToArticle);
  }

  async getBookChapterSummaries(bookId: string): Promise<Article[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT ${ARTICLE_SUMMARY_COLUMNS} FROM articles
       WHERE book_id = ? AND content_type = 'book'
       ORDER BY COALESCE(chapter_index, 0) ASC, published_at ASC, id ASC`,
      [bookId]
    );
    return rows.map(rowToArticle);
  }

  async updateBookProgress(
    bookId: string,
    chapterId: string,
    paragraphIndex: number = 0
  ): Promise<void> {
    const safeIdx = Math.max(0, Math.floor(paragraphIndex));
    await this.db.runAsync(
      `UPDATE books
       SET last_chapter_id = ?, last_paragraph_index = ?, updated_at = ?
       WHERE id = ?`,
      [chapterId, safeIdx, Date.now(), bookId]
    );
  }

  async deleteBook(bookId: string): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        "DELETE FROM articles WHERE book_id = ? AND content_type = 'book'",
        [bookId]
      );
      await this.db.runAsync('DELETE FROM books WHERE id = ?', [bookId]);
    });
  }

  // ============================================================
  // Sentence Analyses Cache (Offline / Gemini AI)
  // ============================================================

  async getSentenceAnalysis(
    sentenceKey: string
  ): Promise<SentenceAnalysis | null> {
    const row = await this.db.getFirstAsync<{
      analysis_json: string;
      source: string;
      updated_at: string;
    }>(
      'SELECT analysis_json, source, updated_at FROM sentence_analyses WHERE sentence_key = ?',
      [sentenceKey]
    );
    if (!row) return null;
    const parsed = safeJsonParse<SentenceAnalysis | null>(
      row.analysis_json,
      null
    );
    if (!parsed) return null;
    return {
      ...parsed,
      source: row.source === 'ai' ? 'ai' : 'offline',
      updated_at: row.updated_at || parsed.updated_at,
    };
  }

  async getAnalyzedSentenceKeys(keys: string[]): Promise<Set<string>> {
    const unique = Array.from(
      new Set(keys.filter((k) => typeof k === 'string' && k.length > 0))
    );
    const found = new Set<string>();
    if (unique.length === 0) return found;

    const CHUNK_SIZE = 400;
    for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
      const chunk = unique.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = await this.db.getAllAsync<{ sentence_key: string }>(
        `SELECT sentence_key FROM sentence_analyses WHERE source = 'ai' AND sentence_key IN (${placeholders})`,
        chunk
      );
      for (const row of rows) {
        if (row.sentence_key) {
          found.add(String(row.sentence_key));
        }
      }
    }
    return found;
  }

  async saveSentenceAnalysis(
    sentenceKey: string,
    sentenceText: string,
    language: Language,
    script: ScriptType,
    analysis: SentenceAnalysis
  ): Promise<void> {
    const updatedAt = analysis.updated_at || new Date().toISOString();
    const payload: SentenceAnalysis = {
      ...analysis,
      updated_at: updatedAt,
    };
    await this.db.runAsync(
      `INSERT INTO sentence_analyses (
        sentence_key, sentence_text, language, script, analysis_json, source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sentence_key) DO UPDATE SET
        analysis_json = excluded.analysis_json,
        source = excluded.source,
        updated_at = excluded.updated_at`,
      [
        sentenceKey,
        sentenceText,
        language,
        script,
        JSON.stringify(payload),
        payload.source,
        updatedAt,
      ]
    );
  }

  // ============================================================
  // Vocabulary & Word Status
  // ============================================================

  async getVocabById(id: string): Promise<VocabWithStatus | null> {
    const row = await this.db.getFirstAsync<Record<string, unknown>>(
      `SELECT v.*, ws.status AS ws_status, ws.updated_at AS ws_updated_at
       FROM vocab v
       LEFT JOIN word_status ws ON ws.vocab_id = v.id
       WHERE v.id = ?`,
      [id]
    );
    if (!row) return null;
    return this.rowToVocabWithStatus(row);
  }

  async getVocabByIds(ids: string[]): Promise<Record<string, VocabEntry>> {
    const unique = Array.from(
      new Set(ids.filter((v) => typeof v === 'string' && v.length > 0))
    );
    const out: Record<string, VocabEntry> = {};
    if (unique.length === 0) return out;

    const CHUNK_SIZE = 400;
    for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
      const chunk = unique.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = await this.db.getAllAsync<Record<string, unknown>>(
        `SELECT * FROM vocab WHERE id IN (${placeholders})`,
        chunk
      );
      for (const row of rows) {
        const entry = this.rowToVocabWithStatus(row);
        out[entry.id] = entry;
      }
    }
    return out;
  }

  async searchVocab(filter?: VocabFilter): Promise<VocabWithStatus[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.language) {
      clauses.push('v.language = ?');
      params.push(filter.language);
    }
    if (filter?.level) {
      clauses.push('v.level = ?');
      params.push(filter.level);
    }
    if (filter?.status) {
      if (filter.status === 'new') {
        clauses.push("(ws.status IS NULL OR ws.status = 'new')");
      } else {
        clauses.push('ws.status = ?');
        params.push(filter.status);
      }
    }
    if (filter?.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      clauses.push(
        '(v.lemma LIKE ? OR v.reading LIKE ? OR v.han_viet LIKE ? OR v.meanings_vi_json LIKE ? OR v.meanings_en_json LIKE ? OR COALESCE(v.simplified, \'\') LIKE ? OR COALESCE(v.traditional, \'\') LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    clauses.push(
      "NOT (LOWER(COALESCE(v.pos, '')) IN ('proper_noun', 'name', 'place', 'org', 'number', 'foreign', 'symbol', 'punct') AND v.level IS NULL)"
    );

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = filter?.limit ? Math.max(1, Math.floor(filter.limit)) : 200;
    const offset = filter?.offset ? Math.max(0, Math.floor(filter.offset)) : 0;

    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      `SELECT v.*, ws.status AS ws_status, ws.updated_at AS ws_updated_at
       FROM vocab v
       LEFT JOIN word_status ws ON ws.vocab_id = v.id
       ${where}
       ORDER BY v.level ASC, v.lemma ASC`,
      params
    );
    return rows
      .map((r) => this.rowToVocabWithStatus(r))
      .filter((entry) => {
        if (VOCAB_DIGIT_RE.test(entry.lemma)) return false;
        if (entry.language === 'de') {
          return VOCAB_GERMAN_LATIN_RE.test(entry.lemma);
        }
        return VOCAB_CJK_KANA_RE.test(entry.lemma);
      })
      .slice(offset, offset + limit);
  }

  async upsertAiVocabItems(
    language: Language,
    items: AiExtractedVocab[]
  ): Promise<Record<string, VocabEntry>> {
    const result: Record<string, VocabEntry> = {};
    if (!Array.isArray(items) || items.length === 0) return result;

    const validItems: Array<{ id: string; item: AiExtractedVocab; lemma: string }> = [];
    const seenIds = new Set<string>();
    for (const raw of items) {
      if (!raw || typeof raw.lemma !== 'string') continue;
      const lemma = raw.lemma.trim();
      if (!lemma) continue;
      const id = `${language}:${lemma}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      validItems.push({ id, item: raw, lemma });
    }
    if (validItems.length === 0) return result;

    const existingMap = await this.getVocabByIds(validItems.map((v) => v.id));

    await this.db.withTransactionAsync(async () => {
      for (const { id, item, lemma } of validItems) {
        const prev = existingMap[id];
        const incomingReading = (item.reading ?? '').trim();
        const incomingHanViet = (item.han_viet ?? '').trim();
        const incomingPos = (item.pos ?? '').trim();
        const incomingLevel: VocabLevel = item.level ?? null;
        const incomingVi = Array.isArray(item.meanings_vi) ? item.meanings_vi : [];
        const incomingEn = Array.isArray(item.meanings_en) ? item.meanings_en : [];

        const merged: VocabEntry = {
          lemma: prev?.lemma || lemma,
          language,
          reading: prev?.reading?.trim() ? prev.reading : incomingReading,
          simplified:
            prev?.simplified ?? (language === 'zh' ? lemma : null),
          traditional: prev?.traditional ?? null,
          han_viet: prev?.han_viet?.trim() ? prev.han_viet : incomingHanViet,
          level: prev?.level ?? incomingLevel,
          pos: prev?.pos?.trim() ? prev.pos : incomingPos,
          meanings_vi: mergeUniqueStrings(prev?.meanings_vi ?? [], incomingVi),
          meanings_en: mergeUniqueStrings(prev?.meanings_en ?? [], incomingEn),
        };

        await this.db.runAsync(
          `INSERT INTO vocab (
            id, lemma, language, reading, simplified, traditional,
            han_viet, level, pos, meanings_vi_json, meanings_en_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            reading = excluded.reading,
            simplified = excluded.simplified,
            traditional = excluded.traditional,
            han_viet = excluded.han_viet,
            level = excluded.level,
            pos = excluded.pos,
            meanings_vi_json = excluded.meanings_vi_json,
            meanings_en_json = excluded.meanings_en_json`,
          [
            id,
            merged.lemma,
            merged.language,
            merged.reading,
            merged.simplified,
            merged.traditional,
            merged.han_viet,
            merged.level,
            merged.pos,
            JSON.stringify(merged.meanings_vi),
            JSON.stringify(merged.meanings_en),
          ]
        );

        result[id] = merged;
        existingMap[id] = merged;
      }
    });

    return result;
  }

  private rowToVocabWithStatus(row: Record<string, unknown>): VocabWithStatus {
    return {
      id: String(row.id),
      lemma: String(row.lemma),
      language: String(row.language) as Language,
      reading: String(row.reading ?? ''),
      simplified: row.simplified ? String(row.simplified) : null,
      traditional: row.traditional ? String(row.traditional) : null,
      han_viet: String(row.han_viet ?? ''),
      level: (row.level as VocabEntry['level']) ?? null,
      pos: String(row.pos ?? ''),
      meanings_vi: safeJsonParse<string[]>(row.meanings_vi_json as string, []),
      meanings_en: safeJsonParse<string[]>(row.meanings_en_json as string, []),
      status: ((row.ws_status as WordStatus | null) ?? 'new') as WordStatus,
      updatedAt:
        row.ws_updated_at !== null && row.ws_updated_at !== undefined
          ? Number(row.ws_updated_at)
          : null,
    };
  }

  async getWordStatus(vocabId: string): Promise<WordStatus> {
    const row = await this.db.getFirstAsync<{ status: string }>(
      'SELECT status FROM word_status WHERE vocab_id = ?',
      [vocabId]
    );
    return (row?.status as WordStatus) ?? 'new';
  }

  async getAllWordStatuses(): Promise<Record<string, WordStatus>> {
    const rows = await this.db.getAllAsync<{ vocab_id: string; status: string }>(
      'SELECT vocab_id, status FROM word_status'
    );
    const map: Record<string, WordStatus> = {};
    for (const r of rows) {
      map[r.vocab_id] = r.status as WordStatus;
    }
    return map;
  }

  async setWordStatus(vocabId: string, status: WordStatus): Promise<void> {
    const now = Date.now();
    await this.db.runAsync(
      `INSERT INTO word_status (vocab_id, status, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(vocab_id) DO UPDATE SET
         status = excluded.status,
         updated_at = excluded.updated_at`,
      [vocabId, status, now]
    );
  }

  // ============================================================
  // Decks
  // ============================================================

  async getDecks(): Promise<Deck[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM decks ORDER BY created_at ASC'
    );
    return rows.map(rowToDeck);
  }

  async getDeckById(id: string): Promise<Deck | null> {
    const row = await this.db.getFirstAsync<Record<string, unknown>>(
      'SELECT * FROM decks WHERE id = ?',
      [id]
    );
    return row ? rowToDeck(row) : null;
  }

  async getDecksWithStats(now: number = Date.now()): Promise<DeckWithStats[]> {
    const decks = await this.getDecks();
    const result: DeckWithStats[] = [];

    for (const deck of decks) {
      const cards = await this.getCardsByDeck(deck.id);
      const logsToday = await this.getTodayReviewLogs(deck.id, now);
      const stats = getStudyQueueStats(cards, deck.config, logsToday, now);
      const suspendedCount = cards.filter((c) => c.suspended).length;

      result.push({
        ...deck,
        newDue: stats.newRemaining,
        learningDue: stats.learningDue,
        reviewDue: stats.reviewRemaining,
        totalDue: stats.totalDue,
        totalCards: cards.length,
        suspendedCount,
        newStudiedToday: stats.newStudiedToday,
        reviewsDoneToday: stats.reviewsDoneToday,
      });
    }

    return result;
  }

  async createDeck(
    name: string,
    description: string = '',
    config?: Partial<DeckConfig>,
    language: Language | null = null,
    id?: string
  ): Promise<Deck> {
    const now = Date.now();
    const deckId = id ?? `deck_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const mergedConfig: DeckConfig = { ...DEFAULT_DECK_CONFIG, ...(config ?? {}) };

    await this.db.runAsync(
      `INSERT INTO decks (id, name, description, language, config_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        deckId,
        name.trim() || 'Bộ thẻ mới',
        description,
        language,
        JSON.stringify(mergedConfig),
        now,
        now,
      ]
    );

    return {
      id: deckId,
      name: name.trim() || 'Bộ thẻ mới',
      description,
      language,
      config: mergedConfig,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateDeck(
    id: string,
    updates: {
      name?: string;
      description?: string;
      language?: Language | null;
      config?: Partial<DeckConfig>;
    }
  ): Promise<Deck | null> {
    const existing = await this.getDeckById(id);
    if (!existing) return null;

    const now = Date.now();
    const nextName = updates.name !== undefined ? updates.name.trim() || existing.name : existing.name;
    const nextDesc = updates.description !== undefined ? updates.description : existing.description;
    const nextLang = updates.language !== undefined ? updates.language : existing.language;
    const nextConfig: DeckConfig = updates.config
      ? { ...existing.config, ...updates.config }
      : existing.config;

    await this.db.runAsync(
      `UPDATE decks SET name = ?, description = ?, language = ?, config_json = ?, updated_at = ?
       WHERE id = ?`,
      [nextName, nextDesc, nextLang, JSON.stringify(nextConfig), now, id]
    );

    return {
      ...existing,
      name: nextName,
      description: nextDesc,
      language: nextLang,
      config: nextConfig,
      updatedAt: now,
    };
  }

  async deleteDeck(id: string): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM review_logs WHERE deck_id = ?', [id]);
      await this.db.runAsync('DELETE FROM cards WHERE deck_id = ?', [id]);
      await this.db.runAsync('DELETE FROM decks WHERE id = ?', [id]);
    });
  }

  async resetDeckProgress(id: string, now: number = Date.now()): Promise<void> {
    const deck = await this.getDeckById(id);
    const startEase = deck?.config.startingEase ?? DEFAULT_DECK_CONFIG.startingEase;
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM review_logs WHERE deck_id = ?', [id]);
      await this.db.runAsync(
        `UPDATE cards SET
          state = 'new', step_index = 0, due_at = ?, last_review_at = NULL,
          reps = 0, lapses = 0, is_leech = 0, interval_days = 0,
          ease_factor = ?, stability = 0, difficulty = 0,
          scheduled_days = 0, elapsed_days = 0, updated_at = ?
         WHERE deck_id = ?`,
        [now, startEase, now, id]
      );
    });
  }

  // ============================================================
  // Cards & Reviews
  // ============================================================

  async getCardsByDeck(deckId: string): Promise<Card[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM cards WHERE deck_id = ? ORDER BY created_at ASC',
      [deckId]
    );
    return rows.map(rowToCard);
  }

  async getCardById(id: string): Promise<Card | null> {
    const row = await this.db.getFirstAsync<Record<string, unknown>>(
      'SELECT * FROM cards WHERE id = ?',
      [id]
    );
    return row ? rowToCard(row) : null;
  }

  async hasCardForWord(deckId: string, vocabId: string): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ id: string }>(
      'SELECT id FROM cards WHERE deck_id = ? AND vocab_id = ? LIMIT 1',
      [deckId, vocabId]
    );
    return Boolean(row);
  }

  async createCard(input: CreateCardInput, now: number = Date.now()): Promise<Card> {
    const deck = await this.getDeckById(input.deckId);
    const card = createEmptyCard(input, deck?.config ?? DEFAULT_DECK_CONFIG, undefined, now);
    await this.insertCard(card);
    return card;
  }

  async createCardFromVocab(
    deckId: string,
    vocabId: string,
    vocab: VocabEntry,
    context?: {
      script?: ScriptType;
      frontWord?: string;
      exampleSentence?: string;
      exampleTranslationVi?: string;
      sourceArticleId?: string | null;
      sourceArticleTitle?: string;
    }
  ): Promise<Card> {
    const card = await this.createCard({
      deckId,
      vocabId,
      language: vocab.language,
      script:
        context?.script ??
        (vocab.language === 'ja'
          ? 'ja'
          : vocab.language === 'de'
            ? 'de'
            : 'zh-Hans'),
      frontWord: context?.frontWord ?? vocab.lemma,
      simplified: vocab.simplified,
      traditional: vocab.traditional,
      reading: vocab.reading,
      hanViet: vocab.han_viet,
      level: vocab.level,
      pos: vocab.pos,
      meaningsVi: vocab.meanings_vi,
      meaningsEn: vocab.meanings_en,
      exampleSentence: context?.exampleSentence ?? '',
      exampleTranslationVi: context?.exampleTranslationVi ?? '',
      sourceArticleId: context?.sourceArticleId ?? null,
      sourceArticleTitle: context?.sourceArticleTitle ?? '',
    });

    // If word was still "new", automatically mark it "learning"
    const status = await this.getWordStatus(vocabId);
    if (status === 'new') {
      await this.setWordStatus(vocabId, 'learning');
    }

    return card;
  }

  async insertCard(card: Card): Promise<void> {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO cards (
        id, deck_id, vocab_id, language, script, front_word, simplified, traditional,
        reading, han_viet, level, pos, meanings_vi_json, meanings_en_json,
        example_sentence, example_translation_vi, source_article_id, source_article_title,
        state, step_index, due_at, last_review_at, reps, lapses, suspended, is_leech,
        interval_days, ease_factor, stability, difficulty, scheduled_days, elapsed_days,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        card.id,
        card.deckId,
        card.vocabId,
        card.language,
        card.script,
        card.frontWord,
        card.simplified,
        card.traditional,
        card.reading,
        card.hanViet,
        card.level,
        card.pos,
        JSON.stringify(card.meaningsVi),
        JSON.stringify(card.meaningsEn),
        card.exampleSentence,
        card.exampleTranslationVi,
        card.sourceArticleId,
        card.sourceArticleTitle,
        card.state,
        card.stepIndex,
        card.dueAt,
        card.lastReviewAt,
        card.reps,
        card.lapses,
        card.suspended ? 1 : 0,
        card.isLeech ? 1 : 0,
        card.intervalDays,
        card.easeFactor,
        card.stability,
        card.difficulty,
        card.scheduledDays,
        card.elapsedDays,
        card.createdAt,
        card.updatedAt,
      ]
    );
  }

  async updateCard(card: Card): Promise<void> {
    await this.insertCard({ ...card, updatedAt: Date.now() });
  }

  async updateCardContent(
    cardId: string,
    updates: UpdateCardContentInput
  ): Promise<Card | null> {
    const existing = await this.getCardById(cardId);
    if (!existing) return null;
    const updated: Card = {
      ...existing,
      frontWord:
        updates.frontWord !== undefined
          ? updates.frontWord.trim() || existing.frontWord
          : existing.frontWord,
      reading: updates.reading !== undefined ? updates.reading.trim() : existing.reading,
      hanViet: updates.hanViet !== undefined ? updates.hanViet.trim() : existing.hanViet,
      simplified:
        updates.simplified !== undefined ? updates.simplified : existing.simplified,
      traditional:
        updates.traditional !== undefined ? updates.traditional : existing.traditional,
      level: updates.level !== undefined ? updates.level : existing.level,
      pos: updates.pos !== undefined ? updates.pos.trim() : existing.pos,
      meaningsVi:
        updates.meaningsVi !== undefined ? updates.meaningsVi : existing.meaningsVi,
      meaningsEn:
        updates.meaningsEn !== undefined ? updates.meaningsEn : existing.meaningsEn,
      exampleSentence:
        updates.exampleSentence !== undefined
          ? updates.exampleSentence.trim()
          : existing.exampleSentence,
      exampleTranslationVi:
        updates.exampleTranslationVi !== undefined
          ? updates.exampleTranslationVi.trim()
          : existing.exampleTranslationVi,
      suspended:
        updates.suspended !== undefined ? updates.suspended : existing.suspended,
      updatedAt: Date.now(),
    };
    await this.insertCard(updated);
    return updated;
  }

  async toggleSuspendCard(cardId: string): Promise<Card | null> {
    const card = await this.getCardById(cardId);
    if (!card) return null;
    const updated: Card = {
      ...card,
      suspended: !card.suspended,
      updatedAt: Date.now(),
    };
    await this.insertCard(updated);
    return updated;
  }

  async deleteCard(cardId: string): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM review_logs WHERE card_id = ?', [cardId]);
      await this.db.runAsync('DELETE FROM cards WHERE id = ?', [cardId]);
    });
  }

  async getTodayReviewLogs(
    deckId: string,
    now: number = Date.now()
  ): Promise<ReviewLog[]> {
    const startOfDay = getStartOfLocalDay(now);
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM review_logs WHERE deck_id = ? AND reviewed_at >= ? ORDER BY reviewed_at ASC',
      [deckId, startOfDay]
    );
    return rows.map(rowToReviewLog);
  }

  async getStudyQueue(
    deckId: string,
    now: number = Date.now()
  ): Promise<StudyQueueResult> {
    const deck = await this.getDeckById(deckId);
    if (!deck) {
      return {
        cards: [],
        stats: {
          newRemaining: 0,
          learningDue: 0,
          reviewRemaining: 0,
          totalDue: 0,
          newStudiedToday: 0,
          reviewsDoneToday: 0,
        },
      };
    }
    const cards = await this.getCardsByDeck(deckId);
    const logsToday = await this.getTodayReviewLogs(deckId, now);
    return buildStudyQueue(cards, deck.config, logsToday, now);
  }

  async submitReview(
    cardId: string,
    rating: ReviewRating,
    now: number = Date.now()
  ): Promise<ReviewOutcome> {
    const card = await this.getCardById(cardId);
    if (!card) {
      throw new Error(`Card not found: ${cardId}`);
    }
    const deck = await this.getDeckById(card.deckId);
    const config = deck?.config ?? DEFAULT_DECK_CONFIG;
    const outcome = reviewCard(card, rating, config, now);

    await this.db.withTransactionAsync(async () => {
      await this.insertCard(outcome.card);
      await this.db.runAsync(
        `INSERT INTO review_logs (
          id, card_id, deck_id, rating, algorithm, state_before, state_after,
          interval_before_days, interval_after_days, ease_before, ease_after,
          stability_before, stability_after, difficulty_before, difficulty_after,
          elapsed_days, reviewed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          outcome.log.id,
          outcome.log.cardId,
          outcome.log.deckId,
          outcome.log.rating,
          outcome.log.algorithm,
          outcome.log.stateBefore,
          outcome.log.stateAfter,
          outcome.log.intervalBeforeDays,
          outcome.log.intervalAfterDays,
          outcome.log.easeBefore,
          outcome.log.easeAfter,
          outcome.log.stabilityBefore,
          outcome.log.stabilityAfter,
          outcome.log.difficultyBefore,
          outcome.log.difficultyAfter,
          outcome.log.elapsedDays,
          outcome.log.reviewedAt,
        ]
      );

      // Promote word status automatically when graduating to a solid review interval
      if (card.vocabId) {
        if (outcome.card.state === 'review' && outcome.card.intervalDays >= 7) {
          await this.setWordStatus(card.vocabId, 'known');
        } else if (outcome.card.state === 'learning' || outcome.card.state === 'relearning') {
          await this.setWordStatus(card.vocabId, 'learning');
        }
      }
    });

    return outcome;
  }

  // ============================================================
  // Settings & Storage Stats
  // ============================================================

  async getSettings(): Promise<AppSettings> {
    const rows = await this.db.getAllAsync<{ key: string; value: string }>(
      'SELECT key, value FROM settings'
    );
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.key] = r.value;
    }

    return {
      feedUrl:
        map.feedUrl && map.feedUrl.trim().length > 0
          ? map.feedUrl
          : DEFAULT_SETTINGS.feedUrl,
      autoSync: map.autoSync !== undefined ? map.autoSync === 'true' : DEFAULT_SETTINGS.autoSync,
      defaultTtsRate:
        map.defaultTtsRate !== undefined
          ? Number(map.defaultTtsRate) || DEFAULT_SETTINGS.defaultTtsRate
          : DEFAULT_SETTINGS.defaultTtsRate,
      showFuriganaPinyin:
        map.showFuriganaPinyin !== undefined
          ? map.showFuriganaPinyin === 'true'
          : DEFAULT_SETTINGS.showFuriganaPinyin,
      showHanViet:
        map.showHanViet !== undefined
          ? map.showHanViet === 'true'
          : DEFAULT_SETTINGS.showHanViet,
      showTranslations:
        map.showTranslations !== undefined
          ? map.showTranslations === 'true'
          : DEFAULT_SETTINGS.showTranslations,
      highlightMode:
        (map.highlightMode as AppSettings['highlightMode']) ??
        DEFAULT_SETTINGS.highlightMode,
      hiddenHighlightLevels: safeJsonParse<string[]>(
        map.hiddenHighlightLevels,
        DEFAULT_SETTINGS.hiddenHighlightLevels
      ),
      darkMode:
        map.darkMode !== undefined
          ? map.darkMode === 'true'
          : DEFAULT_SETTINGS.darkMode,
      lastSyncAt: map.lastSyncAt ? map.lastSyncAt : null,
      ...(() => {
        const legacyKey = (map.geminiApiKey ?? DEFAULT_SETTINGS.geminiApiKey).trim();
        const parsedKeys = normalizeGeminiApiKeyEntries(
          safeJsonParse<unknown>(map.geminiApiKeys, [])
        );
        const geminiApiKeys =
          parsedKeys.length > 0
            ? parsedKeys
            : legacyKey
              ? [{ id: 'legacy_1', label: 'Key 1', key: legacyKey }]
              : [];
        const geminiApiKey =
          parsedKeys.length > 0 ? parsedKeys[0].key : legacyKey;
        return { geminiApiKey, geminiApiKeys };
      })(),
      geminiModel: (() => {
        const raw = map.geminiModel ? map.geminiModel.trim() : '';
        if (!raw || raw === 'gemini-2.5-flash' || raw === 'gemini-2.0-flash') {
          return 'auto';
        }
        return raw;
      })(),
      bookServerUrl: map.bookServerUrl ?? DEFAULT_SETTINGS.bookServerUrl,
      readerFontSize: (() => {
        const parsed = Number(map.readerFontSize);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return DEFAULT_SETTINGS.readerFontSize;
        }
        return Math.max(14, Math.min(32, Math.round(parsed)));
      })(),
      defaultDeckIdJa:
        map.defaultDeckIdJa && map.defaultDeckIdJa.trim().length > 0
          ? map.defaultDeckIdJa.trim()
          : DEFAULT_SETTINGS.defaultDeckIdJa,
      defaultDeckIdZh:
        map.defaultDeckIdZh && map.defaultDeckIdZh.trim().length > 0
          ? map.defaultDeckIdZh.trim()
          : DEFAULT_SETTINGS.defaultDeckIdZh,
      defaultDeckIdDe:
        map.defaultDeckIdDe && map.defaultDeckIdDe.trim().length > 0
          ? map.defaultDeckIdDe.trim()
          : DEFAULT_SETTINGS.defaultDeckIdDe,
      studySwipeConfig: {
        ...DEFAULT_STUDY_SWIPE_CONFIG,
        ...safeJsonParse<Partial<StudySwipeConfig>>(map.studySwipeConfig, {}),
      },
      studyTapConfig: (() => {
        const VALID_TAP_ACTIONS = new Set<StudySwipeAction>([
          'none',
          'reveal',
          'again',
          'hard',
          'good',
          'easy',
          'speak',
        ]);
        const raw = safeJsonParse<unknown>(map.studyTapConfig, null);
        const obj =
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Partial<StudyTapConfig>)
            : {};
        const pickAction = (
          val: unknown,
          fallback: StudySwipeAction
        ): StudySwipeAction =>
          typeof val === 'string' && VALID_TAP_ACTIONS.has(val as StudySwipeAction)
            ? (val as StudySwipeAction)
            : fallback;
        return {
          tapFrontToReveal:
            typeof obj.tapFrontToReveal === 'boolean'
              ? obj.tapFrontToReveal
              : DEFAULT_STUDY_TAP_CONFIG.tapFrontToReveal,
          tapBackEnabled:
            typeof obj.tapBackEnabled === 'boolean'
              ? obj.tapBackEnabled
              : DEFAULT_STUDY_TAP_CONFIG.tapBackEnabled,
          backTapLeft: pickAction(
            obj.backTapLeft,
            DEFAULT_STUDY_TAP_CONFIG.backTapLeft
          ),
          backTapCenter: pickAction(
            obj.backTapCenter,
            DEFAULT_STUDY_TAP_CONFIG.backTapCenter
          ),
          backTapRight: pickAction(
            obj.backTapRight,
            DEFAULT_STUDY_TAP_CONFIG.backTapRight
          ),
        };
      })(),
    };
  }

  async updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    const toWrite: Record<string, unknown> = { ...partial };

    if (partial.geminiApiKeys !== undefined) {
      const normalizedKeys = normalizeGeminiApiKeyEntries(partial.geminiApiKeys);
      toWrite.geminiApiKeys = normalizedKeys;
      toWrite.geminiApiKey = normalizedKeys[0]?.key ?? '';
    } else if (partial.geminiApiKey !== undefined) {
      const trimmedLegacy = partial.geminiApiKey.trim();
      toWrite.geminiApiKey = trimmedLegacy;
      const existingRow = await this.db.getFirstAsync<{ value: string }>(
        'SELECT value FROM settings WHERE key = ?',
        ['geminiApiKeys']
      );
      const existingKeys = normalizeGeminiApiKeyEntries(
        safeJsonParse<unknown>(existingRow?.value, [])
      );
      if (existingKeys.length === 0 && trimmedLegacy) {
        toWrite.geminiApiKeys = [
          { id: 'legacy_1', label: 'Key 1', key: trimmedLegacy },
        ];
      }
    }

    await this.db.withTransactionAsync(async () => {
      for (const [key, value] of Object.entries(toWrite)) {
        if (value === undefined) continue;
        const serialized =
          value === null
            ? ''
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
        await this.db.runAsync(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [key, serialized]
        );
      }
    });
    return this.getSettings();
  }

  async getStorageStats(): Promise<StorageStats> {
    const [articles, books, vocab, decks, cards, logs, packs, settings] =
      await Promise.all([
        this.db.getFirstAsync<{ cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM articles WHERE content_type = 'news'"
        ),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM books'),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM vocab'),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM decks'),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM cards'),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM review_logs'),
        this.db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM synced_packs'),
        this.getSettings(),
      ]);

    return {
      articleCount: articles?.cnt ?? 0,
      bookCount: books?.cnt ?? 0,
      vocabCount: vocab?.cnt ?? 0,
      deckCount: decks?.cnt ?? 0,
      cardCount: cards?.cnt ?? 0,
      reviewLogCount: logs?.cnt ?? 0,
      syncedPackCount: packs?.cnt ?? 0,
      lastSyncAt: settings.lastSyncAt,
    };
  }
}

import pako from 'pako';
import { InMemoryDatabaseAdapter } from '../db/inMemoryAdapter';
import { AppRepository } from '../db/repository';
import { DEFAULT_DECK_IDS } from '../db/schema';
import {
  analyzeSentenceWithGemini,
  buildOfflineSentenceAnalysis,
  clearGeminiModelCache,
  discoverAvailableGeminiModels,
  GEMINI_MODEL_OPTIONS,
  GEMINI_PREFERRED_ORDER,
  makeSentenceAnalysisKey,
} from '../analysis/sentenceAnalysisService';
import {
  downloadAndImportBookFromServer,
  fetchBooksManifest,
  importBookPackFromBytes,
  normalizeBookServerUrl,
  validateBookPack,
  validateBooksManifest,
} from '../sync/bookSyncService';
import { BookPack, BooksManifest, ContentPack, Sentence } from '../types';

function makeSampleBookPack(): BookPack {
  return {
    schema_version: 1,
    pack_type: 'book',
    generated_at: '2026-12-24T07:00:00Z',
    book: {
      id: 'book_norwegian_wood',
      title: 'ノルウェイの森',
      author: '村上春樹',
      language: 'ja',
      script: 'ja',
      description: 'Tiểu thuyết kinh điển Nhật Bản (sample test)',
      chapter_count: 2,
      created_at: '2026-12-24T07:00:00Z',
    },
    chapters: [
      {
        id: 'book_norwegian_wood_ch1',
        source_id: 'book_norwegian_wood',
        source_name: 'ノルウェイの森',
        language: 'ja',
        script: 'ja',
        url: '',
        published_at: '2026-12-20T00:00:00Z',
        title: '第一章',
        title_vi: 'Chương 1',
        level_summary: { dominant: 'N3', counts: { N3: 2 } },
        chapter_index: 1,
        book_id: 'book_norwegian_wood',
        content_type: 'book',
        paragraphs: [
          {
            index: 0,
            text: '僕は森の中にいた。',
            translation_vi: 'Tôi đang ở trong khu rừng.',
            sentences: [
              {
                index: 0,
                text: '僕は森の中にいた。',
                translation_vi: 'Tôi đang ở trong khu rừng.',
                tokens: [
                  { s: '僕', l: '僕', r: 'ぼく', p: false, lvl: 'N5', vid: 'ja:僕' },
                  { s: 'は', l: 'は', r: 'は', p: false, lvl: 'N5', vid: null },
                  { s: '森', l: '森', r: 'もり', p: false, lvl: 'N4', vid: 'ja:森' },
                  { s: 'の', l: 'の', r: 'の', p: false, lvl: 'N5', vid: null },
                  { s: '中', l: '中', r: 'なか', p: false, lvl: 'N5', vid: null },
                  { s: 'に', l: 'に', r: 'に', p: false, lvl: 'N5', vid: null },
                  { s: 'いた', l: 'いる', r: 'いた', p: false, lvl: 'N5', vid: null },
                  { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'book_norwegian_wood_ch2',
        source_id: 'book_norwegian_wood',
        source_name: 'ノルウェイの森',
        language: 'ja',
        script: 'ja',
        url: '',
        published_at: '2026-12-21T00:00:00Z',
        title: '第二章',
        title_vi: 'Chương 2',
        level_summary: { dominant: 'N3', counts: { N3: 1 } },
        chapter_index: 2,
        book_id: 'book_norwegian_wood',
        content_type: 'book',
        paragraphs: [],
      },
    ],
    vocab: {
      'ja:僕': {
        lemma: '僕',
        language: 'ja',
        reading: 'ぼく',
        simplified: null,
        traditional: null,
        han_viet: 'BỘC',
        level: 'N5',
        pos: 'pronoun',
        meanings_vi: ['tôi (nam giới)'],
        meanings_en: ['I, me'],
      },
      'ja:森': {
        lemma: '森',
        language: 'ja',
        reading: 'もり',
        simplified: null,
        traditional: null,
        han_viet: 'SÂM',
        level: 'N4',
        pos: 'noun',
        meanings_vi: ['khu rừng'],
        meanings_en: ['forest'],
      },
    },
  };
}

describe('Books, Migration & Hybrid Sentence Analysis', () => {
  test('upserts book packs, excludes chapters from news queries, tracks progress, and preserves vocab/cards on delete', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const newsPack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_2026-12-24',
      generated_at: '2026-12-24T01:00:00Z',
      articles: [
        {
          id: 'news_1',
          source_id: 'asahi',
          source_name: '朝日新聞',
          language: 'ja',
          script: 'ja',
          url: 'https://example.com/1',
          published_at: '2026-12-24T01:00:00Z',
          title: '今日のニュース',
          title_vi: 'Tin hôm nay',
          level_summary: { dominant: 'N3', counts: {} },
          paragraphs: [],
        },
      ],
      vocab: {},
    };
    await repo.upsertContentPack(newsPack);

    const bookPack = makeSampleBookPack();
    const upsertRes = await repo.upsertBookPack(bookPack);
    expect(upsertRes.bookId).toBe('book_norwegian_wood');
    expect(upsertRes.chaptersAdded).toBe(2);
    expect(upsertRes.vocabAdded).toBe(2);

    // News queries MUST NOT include book chapters
    const newsOnly = await repo.getArticles();
    expect(newsOnly.map((a) => a.id)).toEqual(['news_1']);

    const bookOnly = await repo.getArticles({ contentType: 'book' });
    expect(bookOnly.length).toBe(2);

    const allContent = await repo.getArticles({ contentType: 'all' });
    expect(allContent.length).toBe(3);

    const dates = await repo.getAvailableArticleDates();
    expect(dates).toEqual(['2026-12-24']);

    // Storage stats keep news and bookCount separated
    const stats = await repo.getStorageStats();
    expect(stats.articleCount).toBe(1);
    expect(stats.bookCount).toBe(1);

    // Book chapters ordered by chapter_index
    const chapters = await repo.getBookChapters('book_norwegian_wood');
    expect(chapters.map((c) => c.chapter_index)).toEqual([1, 2]);
    expect(chapters[0].content_type).toBe('book');

    // Progress tracking & read status
    await repo.setArticleRead('book_norwegian_wood_ch1', true);
    await repo.updateBookProgress(
      'book_norwegian_wood',
      'book_norwegian_wood_ch2',
      3
    );

    const books = await repo.getBooksWithProgress('ja');
    expect(books.length).toBe(1);
    expect(books[0].read_chapter_count).toBe(1);
    expect(books[0].imported_chapter_count).toBe(2);
    expect(books[0].last_chapter_id).toBe('book_norwegian_wood_ch2');
    expect(books[0].last_chapter_index).toBe(2);
    expect(books[0].last_paragraph_index).toBe(3);

    // Re-upserting book pack preserves progress & read status
    await repo.upsertBookPack(bookPack);
    const afterReupsert = await repo.getBookById('book_norwegian_wood');
    expect(afterReupsert?.last_chapter_id).toBe('book_norwegian_wood_ch2');
    expect(afterReupsert?.read_chapter_count).toBe(1);

    // Create flashcard from book vocab
    const vocab = await repo.getVocabById('ja:森');
    expect(vocab).not.toBeNull();
    await repo.createCardFromVocab(DEFAULT_DECK_IDS.JAPANESE, 'ja:森', vocab!);

    // Delete book -> removes book + chapters, preserves shared vocab & cards
    await repo.deleteBook('book_norwegian_wood');
    expect(await repo.getBookById('book_norwegian_wood')).toBeNull();
    expect(await repo.getBookChapters('book_norwegian_wood')).toEqual([]);
    expect(await repo.getVocabById('ja:森')).not.toBeNull();
    const jaCards = await repo.getCardsByDeck(DEFAULT_DECK_IDS.JAPANESE);
    expect(jaCards.some((c) => c.vocabId === 'ja:森')).toBe(true);
    db.close();
  });

  test('migrates legacy articles table safely without book/read columns', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    // Simulate older schema before books & read status existed
    await db.execAsync(`
      CREATE TABLE articles (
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
        created_at INTEGER NOT NULL
      );
      INSERT INTO articles VALUES (
        'legacy_1', 'pack_old', 'asahi', '朝日新聞', 'ja', 'ja',
        'https://example.com', '2026-12-01T00:00:00Z', '旧記事', 'Bài cũ',
        '{}', '[]', 1000
      );
    `);

    const repo = new AppRepository(db);
    await repo.initialize();

    const articles = await repo.getArticles();
    expect(articles.length).toBe(1);
    expect(articles[0].id).toBe('legacy_1');
    expect(articles[0].content_type).toBe('news');
    expect(articles[0].is_read).toBe(false);
    db.close();
  });

  test('persists geminiApiKey, geminiModel (auto default & legacy normalization), bookServerUrl settings and sentence_analyses cache', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    expect(GEMINI_MODEL_OPTIONS).toEqual([
      'auto',
      'gemini-helium',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
    expect(GEMINI_PREFERRED_ORDER[0]).toBe('gemini-helium');

    const defaults = await repo.getSettings();
    expect(defaults.geminiApiKey).toBe('');
    expect(defaults.geminiModel).toBe('auto');
    expect(defaults.bookServerUrl).toBe('');

    // Legacy persisted values normalize to 'auto'
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('geminiModel', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ['gemini-2.5-flash']
    );
    expect((await repo.getSettings()).geminiModel).toBe('auto');

    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('geminiModel', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ['gemini-2.0-flash']
    );
    expect((await repo.getSettings()).geminiModel).toBe('auto');

    // Explicit new models are preserved
    for (const m of ['gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-custom-exp']) {
      const saved = await repo.updateSettings({ geminiModel: m });
      expect(saved.geminiModel).toBe(m);
    }

    const updated = await repo.updateSettings({
      geminiApiKey: 'AIzaTestKey123',
      geminiModel: 'gemini-3.8-flash',
      bookServerUrl: '192.168.1.50:8765',
    });
    expect(updated.geminiApiKey).toBe('AIzaTestKey123');
    expect(updated.geminiModel).toBe('gemini-3.8-flash');
    expect(updated.bookServerUrl).toBe('192.168.1.50:8765');

    const key = makeSentenceAnalysisKey('ja', '  静かな   森に  いた。 ');
    expect(key).toBe('ja:静かな 森に いた。');

    expect(await repo.getSentenceAnalysis(key)).toBeNull();
    await repo.saveSentenceAnalysis(key, '静かな森にいた。', 'ja', 'ja', {
      reading_full: 'しずかなもりにいた。',
      translation_vi: 'Đã ở trong khu rừng yên tĩnh.',
      clauses: [{ text: '静かな森に', role: 'Nơi chốn', meaning_vi: 'Trong khu rừng yên tĩnh' }],
      grammar_points: [],
      source: 'ai',
    });

    const cached = await repo.getSentenceAnalysis(key);
    expect(cached?.source).toBe('ai');
    expect(cached?.translation_vi).toBe('Đã ở trong khu rừng yên tĩnh.');
    expect(cached?.clauses.length).toBe(1);
    db.close();
  });

  test('buildOfflineSentenceAnalysis detects JA Murakami & ZH HSK grammar patterns', () => {
    const jaSent: Sentence = {
      index: 0,
      text: '僕にも、君にも同じ夢が続いていた。',
      translation_vi: 'Cả tôi lẫn bạn đều tiếp tục mơ cùng một giấc mơ.',
      tokens: [
        { s: '僕', l: '僕', r: 'ぼく', p: false, lvl: 'N5', vid: null },
        { s: 'にも', l: 'にも', r: 'にも', p: false, lvl: 'N4', vid: null },
        { s: '、', l: '、', r: '', p: true, lvl: null, vid: null },
        { s: '君', l: '君', r: 'きみ', p: false, lvl: 'N4', vid: null },
        { s: 'にも', l: 'にも', r: 'にも', p: false, lvl: 'N4', vid: null },
        { s: '同じ', l: '同じ', r: 'おなじ', p: false, lvl: 'N5', vid: null },
        { s: '夢', l: '夢', r: 'ゆめ', p: false, lvl: 'N4', vid: null },
        { s: 'が', l: 'が', r: 'が', p: false, lvl: 'N5', vid: null },
        { s: '続いていた', l: '続く', r: 'つづいていた', p: false, lvl: 'N3', vid: null },
        { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
      ],
    };
    const jaAnalysis = buildOfflineSentenceAnalysis(jaSent, 'ja', 'ja');
    expect(jaAnalysis.source).toBe('offline');
    expect(jaAnalysis.reading_full).toContain('ぼく');
    expect(jaAnalysis.clauses.length).toBeGreaterThanOrEqual(2);
    expect(
      jaAnalysis.grammar_points.some((g) => g.pattern.includes('Aにも、Bにも'))
    ).toBe(true);
    expect(
      jaAnalysis.grammar_points.some((g) => g.pattern.includes('〜ていた'))
    ).toBe(true);

    const zhSent: Sentence = {
      index: 0,
      text: '虽然下雨了，但是我把书看完了。',
      translation_vi: 'Tuy trời mưa nhưng tôi đã đọc xong sách.',
      tokens: [
        { s: '虽然', l: '虽然', r: 'suīrán', p: false, lvl: 'HSK3', vid: null },
        { s: '下雨', l: '下雨', r: 'xiàyǔ', p: false, lvl: 'HSK2', vid: null },
        { s: '了', l: '了', r: 'le', p: false, lvl: 'HSK1', vid: null },
        { s: '，', l: '，', r: '', p: true, lvl: null, vid: null },
        { s: '但是', l: '但是', r: 'dànshì', p: false, lvl: 'HSK3', vid: null },
        { s: '我', l: '我', r: 'wǒ', p: false, lvl: 'HSK1', vid: null },
        { s: '把', l: '把', r: 'bǎ', p: false, lvl: 'HSK3', vid: null },
        { s: '书', l: '书', r: 'shū', p: false, lvl: 'HSK1', vid: null },
        { s: '看完', l: '看完', r: 'kànwán', p: false, lvl: 'HSK2', vid: null },
        { s: '了', l: '了', r: 'le', p: false, lvl: 'HSK1', vid: null },
        { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
      ],
    };
    const zhAnalysis = buildOfflineSentenceAnalysis(zhSent, 'zh', 'zh-Hans');
    expect(zhAnalysis.source).toBe('offline');
    expect(zhAnalysis.reading_full).toContain('suīrán');
    expect(zhAnalysis.grammar_points.some((g) => g.pattern.includes('把'))).toBe(true);
    expect(
      zhAnalysis.grammar_points.some((g) => g.pattern.includes('虽然…但是…'))
    ).toBe(true);
  });

  test('discoverAvailableGeminiModels filters, strips prefix, caches, and handles errors gracefully', async () => {
    clearGeminiModelCache();
    let calls = 0;
    const mockFetch = jest.fn(async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          models: [
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['generateContent', 'embedContent'] },
            { name: 'models/imagen-3.0', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/veo-2.0', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-native-audio', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/aqa', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/bisection-v1', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-robotics-er', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-no-gen', supportedGenerationMethods: ['countTokens'] },
          ],
        }),
      } as Response;
    });

    const first = await discoverAvailableGeminiModels('key-cache-1', mockFetch as unknown as typeof fetch);
    const second = await discoverAvailableGeminiModels('key-cache-1', mockFetch as unknown as typeof fetch);
    expect(first).toEqual(['gemini-3.8-flash', 'gemini-helium']);
    expect(second).toEqual(['gemini-3.8-flash', 'gemini-helium']);
    expect(calls).toBe(1);

    // Network error returns [] without throwing
    const errFetch = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await discoverAvailableGeminiModels('key-err', errFetch as unknown as typeof fetch)).toEqual([]);

    // HTTP error returns [] without throwing
    const httpErrFetch = jest.fn(async () => ({ ok: false, status: 500 } as Response));
    expect(await discoverAvailableGeminiModels('key-500', httpErrFetch as unknown as typeof fetch)).toEqual([]);
    clearGeminiModelCache();
  });

  test('analyzeSentenceWithGemini auto mode discovers models in priority order', async () => {
    const makeOkAnalysis = (reading: string) =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text:
                      '```json\n' +
                      JSON.stringify({
                        reading_full: reading,
                        translation_vi: 'Tôi đã ở trong rừng.',
                        clauses: [{ text: '僕は', role: 'Chủ đề', meaning_vi: 'Tôi' }],
                        grammar_points: [
                          { pattern: '〜にいた', level: 'N5', explanation: 'Đã ở tại một nơi.' },
                        ],
                      }) +
                      '\n```',
                  },
                ],
              },
            },
          ],
        }),
      }) as Response;

    const runAutoWithModels = async (key: string, modelNames: string[]) => {
      clearGeminiModelCache();
      const calls: string[] = [];
      const mockFetch = jest.fn(async (url: string | URL | Request) => {
        const u = String(url);
        calls.push(u);
        if (u.includes('/v1beta/models?key=')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              models: modelNames.map((n) => ({
                name: `models/${n}`,
                supportedGenerationMethods: ['generateContent'],
              })),
            }),
          } as Response;
        }
        return makeOkAnalysis('ぼくはもりのなかにいた。');
      });

      const res = await analyzeSentenceWithGemini({
        sentenceText: '僕は森の中にいた。',
        language: 'ja',
        script: 'ja',
        apiKey: key,
        model: 'auto',
        fetchImpl: mockFetch as unknown as typeof fetch,
      });
      return { calls, res };
    };

    const r1 = await runAutoWithModels('auto-k1', ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-helium']);
    expect(r1.calls[0]).toContain('/v1beta/models?key=');
    expect(r1.calls[1]).toContain('models/gemini-helium:generateContent');
    expect(r1.res.source).toBe('ai');

    const r2 = await runAutoWithModels('auto-k2', ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-001']);
    expect(r2.calls[1]).toContain('models/gemini-3.8-flash-001:generateContent');

    const r3 = await runAutoWithModels('auto-k3', ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
    expect(r3.calls[1]).toContain('models/gemini-3.5-flash-lite:generateContent');

    clearGeminiModelCache();
  });

  test('analyzeSentenceWithGemini explicit model falls back on 404/400 unsupported up to 4 candidates', async () => {
    clearGeminiModelCache();
    const calls: string[] = [];
    const mockFetch = jest.fn(async (url: string | URL | Request) => {
      const u = String(url);
      calls.push(u);
      if (u.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            models: [
              { name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
        } as Response;
      }
      if (u.includes('gemini-legacy-gone')) {
        return { ok: false, status: 404 } as Response;
      }
      if (u.includes('gemini-helium')) {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: { message: 'Model not supported for generateContent' } }),
        } as Response;
      }
      const wrapped =
        '```json\n' +
        JSON.stringify({
          reading_full: 'ぼくはもりのなかにいた。',
          translation_vi: 'Tôi đã ở trong rừng.',
          clauses: [{ text: '僕は', role: 'Chủ đề', meaning_vi: 'Tôi' }],
          grammar_points: [
            { pattern: '〜にいた', level: 'N5', explanation: 'Đã ở tại một nơi.' },
          ],
        }) +
        '\n```';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: wrapped }] } }],
        }),
      } as Response;
    });

    const result = await analyzeSentenceWithGemini({
      sentenceText: '僕は森の中にいた。',
      language: 'ja',
      script: 'ja',
      apiKey: 'fake-key',
      model: 'gemini-legacy-gone',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(calls[0]).toContain('gemini-legacy-gone');
    expect(calls[1]).toContain('/v1beta/models?key=');
    expect(calls[2]).toContain('gemini-helium');
    expect(calls[3]).toContain('gemini-3.8-flash');
    expect(result.source).toBe('ai');
    expect(result.reading_full).toBe('ぼくはもりのなかにいた。');
    expect(result.grammar_points[0].pattern).toBe('〜にいた');

    // Caps total generateContent attempts at 4 when all models 404
    clearGeminiModelCache();
    const genCalls: string[] = [];
    const all404Fetch = jest.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            models: [
              { name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
        } as Response;
      }
      genCalls.push(u);
      return { ok: false, status: 404 } as Response;
    });

    await expect(
      analyzeSentenceWithGemini({
        sentenceText: 'テスト',
        language: 'ja',
        script: 'ja',
        apiKey: 'key-404',
        model: 'gemini-explicit-404',
        fetchImpl: all404Fetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(/404/);
    expect(genCalls.length).toBe(4);

    await expect(
      analyzeSentenceWithGemini({
        sentenceText: 'テスト',
        language: 'ja',
        script: 'ja',
        apiKey: '',
      })
    ).rejects.toThrow(/API key/i);
    clearGeminiModelCache();
  });

  test('normalizeBookServerUrl, validateBookPack, and Wi-Fi/local book import work for gz & plain JSON', async () => {
    expect(normalizeBookServerUrl('192.168.1.10:8765')).toBe(
      'http://192.168.1.10:8765/books_manifest.json'
    );
    expect(normalizeBookServerUrl('http://192.168.1.10:8765/')).toBe(
      'http://192.168.1.10:8765/books_manifest.json'
    );
    expect(
      normalizeBookServerUrl('http://192.168.1.10:8765/books_manifest.json')
    ).toBe('http://192.168.1.10:8765/books_manifest.json');

    const bookPack = makeSampleBookPack();
    expect(validateBookPack(bookPack).pack_type).toBe('book');
    expect(() => validateBookPack({ schema_version: 1, pack_type: 'news' })).toThrow();

    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const plainBytes = new TextEncoder().encode(JSON.stringify(bookPack));
    const plainRes = await importBookPackFromBytes(repo, plainBytes);
    expect(plainRes.ok).toBe(true);
    expect(plainRes.chaptersAdded).toBe(2);

    const gzBytes = pako.gzip(JSON.stringify(bookPack));
    const manifest: BooksManifest = {
      schema_version: 1,
      updated_at: '2026-12-24T07:00:00Z',
      books: [
        {
          id: bookPack.book.id,
          title: bookPack.book.title,
          author: bookPack.book.author,
          language: bookPack.book.language,
          script: bookPack.book.script,
          chapter_count: 2,
          url: 'books/norwegian_wood.book.json.gz',
          sha256: 'deadbeef',
          size_bytes: gzBytes.byteLength,
        },
      ],
    };
    expect(validateBooksManifest(manifest).books.length).toBe(1);

    const mockFetch = jest.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/books_manifest.json')) {
        return { ok: true, status: 200, json: async () => manifest } as Response;
      }
      if (u.endsWith('/books/norwegian_wood.book.json.gz')) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () =>
            gzBytes.buffer.slice(gzBytes.byteOffset, gzBytes.byteOffset + gzBytes.byteLength),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });

    const fetchedManifest = await fetchBooksManifest(
      '192.168.1.10:8765',
      mockFetch as unknown as typeof fetch
    );
    expect(fetchedManifest.books.length).toBe(1);

    const dlRes = await downloadAndImportBookFromServer(
      repo,
      '192.168.1.10:8765',
      fetchedManifest.books[0],
      mockFetch as unknown as typeof fetch
    );
    expect(dlRes.ok).toBe(true);
    expect(dlRes.bookId).toBe('book_norwegian_wood');
    db.close();
  });

  test('lightweight summary queries omit paragraphs and getVocabByIds batches >400 ids', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const newsPack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_summaries',
      generated_at: '2026-12-24T01:00:00Z',
      articles: [
        {
          id: 'news_s1',
          source_id: 'asahi',
          source_name: '朝日新聞',
          language: 'ja',
          script: 'ja',
          url: 'https://example.com/s1',
          published_at: '2026-12-24T01:00:00Z',
          title: 'News Summary Test',
          title_vi: 'Tin thử nghiệm',
          level_summary: { dominant: 'N3', counts: { N3: 1 } },
          paragraphs: [
            { index: 0, text: '本文です。', translation_vi: '', sentences: [] },
          ],
        },
      ],
      vocab: {},
    };
    await repo.upsertContentPack(newsPack);

    const bookPack = makeSampleBookPack();
    // Add extra vocab (>400) to verify chunking inside getVocabByIds
    for (let i = 0; i < 450; i += 1) {
      const id = `ja:word_${i}`;
      bookPack.vocab[id] = {
        lemma: `語${i}`,
        language: 'ja',
        reading: `ご${i}`,
        simplified: null,
        traditional: null,
        han_viet: '',
        level: 'N3',
        pos: 'noun',
        meanings_vi: [`nghĩa ${i}`],
        meanings_en: [`meaning ${i}`],
      };
    }
    await repo.upsertBookPack(bookPack);

    const articleSummaries = await repo.getArticleSummaries();
    expect(articleSummaries).toHaveLength(1);
    expect(articleSummaries[0].id).toBe('news_s1');
    expect(articleSummaries[0].paragraphs).toEqual([]);
    expect(articleSummaries[0].level_summary.dominant).toBe('N3');

    const chapterSummaries = await repo.getBookChapterSummaries('book_norwegian_wood');
    expect(chapterSummaries).toHaveLength(2);
    expect(chapterSummaries.map((c) => c.chapter_index)).toEqual([1, 2]);
    expect(chapterSummaries[0].paragraphs).toEqual([]);
    expect(chapterSummaries[0].title).toBe('第一章');

    const requestedIds = [
      'ja:僕',
      'ja:僕', // duplicate
      ...Array.from({ length: 450 }, (_, i) => `ja:word_${i}`),
      'ja:does_not_exist',
    ];
    const vocabMap = await repo.getVocabByIds(requestedIds);
    expect(Object.keys(vocabMap)).toHaveLength(451);
    expect(vocabMap['ja:僕'].meanings_vi).toEqual(['tôi (nam giới)']);
    expect(vocabMap['ja:word_449'].meanings_vi).toEqual(['nghĩa 449']);
    expect(vocabMap['ja:does_not_exist']).toBeUndefined();

    db.close();
  });
});

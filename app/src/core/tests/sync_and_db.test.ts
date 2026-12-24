import pako from 'pako';
import seedPackJson from '../../../assets/seed_pack.json';
import { InMemoryDatabaseAdapter } from '../db/inMemoryAdapter';
import { AppRepository } from '../db/repository';
import { DEFAULT_DECK_IDS } from '../db/schema';
import {
  syncFromFeed,
  validateContentPack,
} from '../sync/syncService';
import { ContentPack, Manifest } from '../types';

describe('Pack Ingestion, Word Status & Sync Service', () => {
  const seedPack = seedPackJson as unknown as ContentPack;

  test('seed_pack.json conforms strictly to locked schema and covers ja, zh-Hans, zh-Hant', () => {
    const validated = validateContentPack(seedPack);
    expect(validated.schema_version).toBe(1);
    expect(validated.articles.length).toBeGreaterThanOrEqual(3);

    const scripts = new Set(validated.articles.map((a) => a.script));
    expect(scripts.has('ja')).toBe(true);
    expect(scripts.has('zh-Hans')).toBe(true);
    expect(scripts.has('zh-Hant')).toBe(true);

    // Every non-punctuation token vid must exist in pack.vocab
    for (const article of validated.articles) {
      for (const p of article.paragraphs) {
        for (const s of p.sentences) {
          for (const t of s.tokens) {
            if (!t.p && t.vid) {
              expect(validated.vocab[t.vid]).toBeDefined();
            }
          }
        }
      }
    }
  });

  test('initializes SQLite, seeds default decks + articles, and tracks word status', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);

    const init1 = await repo.initialize(seedPack);
    expect(init1.seeded).toBe(true);

    // Re-init should not duplicate or re-seed
    const init2 = await repo.initialize(seedPack);
    expect(init2.seeded).toBe(false);

    const decks = await repo.getDecksWithStats();
    expect(decks.map((d) => d.id)).toContain(DEFAULT_DECK_IDS.JAPANESE);
    expect(decks.map((d) => d.id)).toContain(DEFAULT_DECK_IDS.CHINESE);

    const allArticles = await repo.getArticles();
    expect(allArticles.length).toBe(seedPack.articles.length);

    const zhHantArticles = await repo.getArticles({ script: 'zh-Hant' });
    expect(zhHantArticles.length).toBe(1);
    expect(zhHantArticles[0].source_id).toBe('udn');

    // Word status persistence & vocab search
    await repo.setWordStatus('ja:経済', 'known');
    expect(await repo.getWordStatus('ja:経済')).toBe('known');

    const knownVocab = await repo.searchVocab({ status: 'known' });
    expect(knownVocab.some((v) => v.id === 'ja:経済')).toBe(true);

    const hsk3Vocab = await repo.searchVocab({ language: 'zh', level: 'HSK3' });
    expect(hsk3Vocab.length).toBeGreaterThan(0);

    // Submit review creates review_log and persists card scheduling
    const jaQueue = await repo.getStudyQueue(DEFAULT_DECK_IDS.JAPANESE);
    expect(jaQueue.cards.length).toBeGreaterThan(0);
    const firstCard = jaQueue.cards[0];
    const outcome = await repo.submitReview(firstCard.id, 4);
    expect(outcome.card.reps).toBe(1);
    expect(outcome.card.state).toBe('review');

    const stats = await repo.getStorageStats();
    expect(stats.articleCount).toBe(seedPack.articles.length);
    expect(stats.reviewLogCount).toBe(1);
    db.close();
  });

  test('syncFromFeed downloads, gunzips, validates, upserts, and skips already synced packs', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const remotePack: ContentPack = {
      ...seedPack,
      pack_id: 'pack_2026-12-23',
      articles: [
        {
          ...seedPack.articles[0],
          id: 'remote_article_1',
          title: '新エネルギー技術が進化',
          title_vi: 'Công nghệ năng lượng mới tiến bộ',
        },
      ],
    };

    const gzBytes = pako.gzip(JSON.stringify(remotePack));
    const manifest: Manifest = {
      schema_version: 1,
      updated_at: '2026-12-23T02:00:00Z',
      packs: [
        {
          id: 'pack_2026-12-23',
          date: '2026-12-23',
          url: 'packs/pack_2026-12-23.json.gz',
          sha256: 'abc123',
          article_count: 1,
          size_bytes: gzBytes.byteLength,
          languages: ['ja'],
        },
      ],
    };

    const mockFetch = jest.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/manifest.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => manifest,
        } as Response;
      }
      if (u.endsWith('/packs/pack_2026-12-23.json.gz')) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () =>
            gzBytes.buffer.slice(gzBytes.byteOffset, gzBytes.byteOffset + gzBytes.byteLength),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });

    const firstSync = await syncFromFeed(
      repo,
      'https://example.github.io/jp-zh-feed',
      mockFetch as unknown as typeof fetch
    );
    expect(firstSync.ok).toBe(true);
    expect(firstSync.packsDownloaded).toBe(1);
    expect(firstSync.articlesAdded).toBe(1);
    expect(await repo.getArticleById('remote_article_1')).not.toBeNull();

    // Second sync should skip unchanged pack
    const secondSync = await syncFromFeed(
      repo,
      'https://example.github.io/jp-zh-feed',
      mockFetch as unknown as typeof fetch
    );
    expect(secondSync.ok).toBe(true);
    expect(secondSync.packsDownloaded).toBe(0);
    expect(secondSync.skippedPacks).toBe(1);
    db.close();
  });

  test('setArticleRead toggles read state and preserves it across pack re-upsert', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize(seedPack);

    const targetId = seedPack.articles[0].id;
    const before = await repo.getArticleById(targetId);
    expect(before?.is_read).toBe(false);

    await repo.setArticleRead(targetId, true);
    const afterRead = await repo.getArticleById(targetId);
    expect(afterRead?.is_read).toBe(true);
    expect(typeof afterRead?.read_at).toBe('number');

    // Re-upserting the same pack should not wipe read status
    await repo.upsertContentPack(seedPack);
    const afterResync = await repo.getArticleById(targetId);
    expect(afterResync?.is_read).toBe(true);

    await repo.setArticleRead(targetId, false);
    const afterUnread = await repo.getArticleById(targetId);
    expect(afterUnread?.is_read).toBe(false);
    expect(afterUnread?.read_at).toBeNull();
    db.close();
  });

  test('hiddenHighlightLevels setting persists cleanly as JSON array', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const initial = await repo.getSettings();
    expect(initial.hiddenHighlightLevels).toEqual([]);

    const updated = await repo.updateSettings({
      hiddenHighlightLevels: ['HSK1', 'other'],
    });
    expect(updated.hiddenHighlightLevels).toEqual(['HSK1', 'other']);

    const reloaded = await repo.getSettings();
    expect(reloaded.hiddenHighlightLevels).toEqual(['HSK1', 'other']);

    const cleared = await repo.updateSettings({ hiddenHighlightLevels: [] });
    expect(cleared.hiddenHighlightLevels).toEqual([]);
    db.close();
  });

  test('searchVocab excludes digits, Latin-only words, and non-leveled proper nouns/symbols while keeping real vocab', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const noisyPack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_noise_test',
      generated_at: '2026-12-24T00:00:00Z',
      articles: [],
      vocab: {
        'zh:0050': {
          lemma: '0050',
          language: 'zh',
          reading: '',
          simplified: '0050',
          traditional: '0050',
          han_viet: '',
          level: null,
          pos: 'number',
          meanings_vi: [],
          meanings_en: [],
        },
        'ja:2026': {
          lemma: '2026',
          language: 'ja',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: null,
          pos: 'noun',
          meanings_vi: [],
          meanings_en: [],
        },
        'zh:Nurhidayah': {
          lemma: 'Nurhidayah',
          language: 'zh',
          reading: '',
          simplified: 'Nurhidayah',
          traditional: 'Nurhidayah',
          han_viet: '',
          level: null,
          pos: 'foreign',
          meanings_vi: [],
          meanings_en: [],
        },
        'zh:２０２５年': {
          lemma: '２０２５年',
          language: 'zh',
          reading: '',
          simplified: '２０２５年',
          traditional: '２０２５年',
          han_viet: '',
          level: null,
          pos: 'noun',
          meanings_vi: [],
          meanings_en: [],
        },
        'ja:山田': {
          lemma: '山田',
          language: 'ja',
          reading: 'やまだ',
          simplified: null,
          traditional: null,
          han_viet: 'SƠN ĐIỀN',
          level: null,
          pos: 'name',
          meanings_vi: [],
          meanings_en: ['Yamada'],
        },
        'zh:北京': {
          lemma: '北京',
          language: 'zh',
          reading: 'Běijīng',
          simplified: '北京',
          traditional: '北京',
          han_viet: 'BẮC KINH',
          level: 'HSK1',
          pos: 'place',
          meanings_vi: ['Bắc Kinh'],
          meanings_en: ['Beijing'],
        },
        'ja:東京': {
          lemma: '東京',
          language: 'ja',
          reading: 'とうきょう',
          simplified: null,
          traditional: null,
          han_viet: 'ĐÔNG KINH',
          level: null,
          pos: 'place',
          meanings_vi: [],
          meanings_en: ['Tokyo'],
        },
        'ja:経済': {
          lemma: '経済',
          language: 'ja',
          reading: 'けいざい',
          simplified: null,
          traditional: null,
          han_viet: 'KINH TẾ',
          level: 'N3',
          pos: 'noun',
          meanings_vi: ['kinh tế'],
          meanings_en: ['economy'],
        },
        'zh:科技': {
          lemma: '科技',
          language: 'zh',
          reading: 'kējì',
          simplified: '科技',
          traditional: '科技',
          han_viet: 'KHOA KỸ',
          level: null,
          pos: 'noun',
          meanings_vi: ['khoa học kỹ thuật'],
          meanings_en: ['science and technology'],
        },
        'ja:Google': {
          lemma: 'Google',
          language: 'ja',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: null,
          pos: 'org',
          meanings_vi: [],
          meanings_en: [],
        },
        'ja:！？': {
          lemma: '！？',
          language: 'ja',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: null,
          pos: 'punct',
          meanings_vi: [],
          meanings_en: [],
        },
      },
    };

    await repo.upsertContentPack(noisyPack);

    const results = await repo.searchVocab({ limit: 50, offset: 0 });
    const ids = results.map((r) => r.id);

    // Excluded
    expect(ids).not.toContain('zh:0050');
    expect(ids).not.toContain('ja:2026');
    expect(ids).not.toContain('zh:Nurhidayah');
    expect(ids).not.toContain('zh:２０２５年');
    expect(ids).not.toContain('ja:山田');
    expect(ids).not.toContain('ja:東京');
    expect(ids).not.toContain('ja:Google');
    expect(ids).not.toContain('ja:！？');

    // Kept (leveled even if place, plus real CJK non-excluded noun)
    expect(ids).toContain('zh:北京');
    expect(ids).toContain('ja:経済');
    expect(ids).toContain('zh:科技');

    // Pagination applies AFTER JS filtering
    const page1 = await repo.searchVocab({ limit: 2, offset: 0 });
    const page2 = await repo.searchVocab({ limit: 2, offset: 2 });
    expect(page1.length).toBe(2);
    expect(page2.length).toBe(1);
    db.close();
  });

  test('getArticles filters by readStatus and date, and getAvailableArticleDates returns descending unique dates', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const base = seedPack.articles[0];
    const pack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_filter_test',
      generated_at: '2026-12-24T00:00:00Z',
      articles: [
        { ...base, id: 'art_24_a', published_at: '2026-12-24T09:00:00Z' },
        { ...base, id: 'art_24_b', published_at: '2026-12-24T06:00:00Z' },
        { ...base, id: 'art_23_a', published_at: '2026-12-23T15:00:00Z' },
        { ...base, id: 'art_22_a', published_at: '2026-12-22T08:00:00Z' },
      ],
      vocab: {},
    };

    await repo.upsertContentPack(pack);
    await repo.setArticleRead('art_24_a', true);
    await repo.setArticleRead('art_22_a', true);

    const dates = await repo.getAvailableArticleDates();
    expect(dates).toEqual(['2026-12-24', '2026-12-23', '2026-12-22']);

    const readOnly = await repo.getArticles({ readStatus: 'read' });
    expect(readOnly.map((a) => a.id)).toEqual(['art_24_a', 'art_22_a']);

    const unreadOnly = await repo.getArticles({ readStatus: 'unread' });
    expect(unreadOnly.map((a) => a.id)).toEqual(['art_24_b', 'art_23_a']);

    const date24 = await repo.getArticles({ date: '2026-12-24' });
    expect(date24.map((a) => a.id)).toEqual(['art_24_a', 'art_24_b']);

    const date24Unread = await repo.getArticles({
      date: '2026-12-24',
      readStatus: 'unread',
    });
    expect(date24Unread.map((a) => a.id)).toEqual(['art_24_b']);
    db.close();
  });

  test('persists readerFontSize, language default decks, studySwipeConfig, deck auto-TTS, and card content edits', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const updatedSettings = await repo.updateSettings({
      readerFontSize: 24,
      defaultDeckIdJa: 'deck_ja_default',
      defaultDeckIdZh: 'deck_zh_default',
      studySwipeConfig: {
        enabled: true,
        frontLeft: 'speak',
        frontRight: 'reveal',
        frontUp: 'reveal',
        frontDown: 'none',
        backLeft: 'hard',
        backRight: 'easy',
        backUp: 'good',
        backDown: 'again',
      },
    });
    expect(updatedSettings.readerFontSize).toBe(24);
    expect(updatedSettings.defaultDeckIdJa).toBe('deck_ja_default');
    expect(updatedSettings.defaultDeckIdZh).toBe('deck_zh_default');
    expect(updatedSettings.studySwipeConfig.frontLeft).toBe('speak');
    expect(updatedSettings.studySwipeConfig.backLeft).toBe('hard');
    expect(updatedSettings.studySwipeConfig.backRight).toBe('easy');

    const reloadedSettings = await repo.getSettings();
    expect(reloadedSettings.readerFontSize).toBe(24);
    expect(reloadedSettings.studySwipeConfig.backDown).toBe('again');

    const deck = await repo.updateDeck('deck_ja_default', {
      config: {
        autoPlayFrontAudio: true,
        autoPlayBackAudio: true,
      },
    });
    expect(deck?.config.autoPlayFrontAudio).toBe(true);
    expect(deck?.config.autoPlayBackAudio).toBe(true);

    const card = await repo.createCard({
      deckId: 'deck_ja_default',
      language: 'ja',
      script: 'ja',
      frontWord: '森',
      reading: 'もり',
      meaningsVi: ['rừng'],
    });
    const reviewed = await repo.submitReview(card.id, 3);
    const edited = await repo.updateCardContent(card.id, {
      frontWord: '森林',
      reading: 'しんりん',
      meaningsVi: ['rừng rậm', 'rừng cây'],
      suspended: true,
    });
    expect(edited?.frontWord).toBe('森林');
    expect(edited?.reading).toBe('しんりん');
    expect(edited?.meaningsVi).toEqual(['rừng rậm', 'rừng cây']);
    expect(edited?.suspended).toBe(true);
    // SRS scheduling state must be preserved on content edit
    expect(edited?.reps).toBe(reviewed.card.reps);
    expect(edited?.dueAt).toBe(reviewed.card.dueAt);

    await repo.deleteCard(card.id);
    expect(await repo.getCardById(card.id)).toBeNull();
    db.close();
  });
});

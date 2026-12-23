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
});

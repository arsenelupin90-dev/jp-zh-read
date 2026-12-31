import { InMemoryDatabaseAdapter } from '../db/inMemoryAdapter';
import { AppRepository } from '../db/repository';
import { DEFAULT_DECK_IDS, SCHEMA_SQL } from '../db/schema';
import {
  analyzeArticleBatchWithAi,
  analyzeSentenceWithKeyRotation,
  buildOfflineSentenceAnalysis,
  clearGeminiModelCache,
  isGeminiQuotaError,
  makeSentenceAnalysisKey,
  resolveGeminiKeyList,
} from '../analysis/sentenceAnalysisService';
import { buildTitleSentence } from '../analysis/titleTokenizer';
import {
  findAdjacentInteractiveToken,
  isTokenHighlighted,
} from '../analysis/tokenNavigation';
import { getVoiceLanguage } from '../tts/ttsService';
import { Article, ContentPack, Sentence, VocabEntry } from '../types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const withBackgroundTts = require('../../../plugins/withBackgroundTts');

function makeJsonResponse(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => text,
  } as unknown as Response;
}

function makeGeminiSuccessResponse(payload: {
  reading_full: string;
  translation_vi: string;
  clauses?: Array<{ text: string; role: string; meaning_vi: string }>;
  grammar_points?: Array<{ pattern: string; level?: string | null; explanation: string }>;
  vocab_items?: Array<{
    lemma: string;
    reading?: string;
    han_viet?: string;
    level?: string | null;
    pos?: string;
    meanings_vi: string[];
    meanings_en: string[];
  }>;
}): Response {
  return makeJsonResponse(200, {
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(payload) }],
        },
      },
    ],
  });
}

function makeGermanSampleArticle(): Article {
  return {
    id: 'art_de_1',
    source_id: 'nachrichtenleicht',
    source_name: 'Nachrichtenleicht',
    language: 'de',
    script: 'de',
    url: 'https://www.nachrichtenleicht.de/demo-straße-100.html',
    published_at: '2026-12-31T08:00:00Z',
    title: 'Große Straße und Computer·programmen 2026!',
    title_vi: 'Con đường lớn và các chương trình máy tính 2026!',
    level_summary: { dominant: 'A1', total_leveled: 2, counts: { A1: 2 } },
    paragraphs: [
      {
        index: 0,
        text: 'Die Straße ist groß, weil viele Menschen lernen.',
        translation_vi: 'Con đường lớn vì nhiều người đang học.',
        sentences: [
          {
            index: 0,
            text: 'Die Straße ist groß, weil viele Menschen lernen.',
            translation_vi: 'Con đường lớn vì nhiều người đang học.',
            tokens: [
              { s: 'Die', l: 'der', r: '', p: false, lvl: 'A1', vid: 'de:der' },
              { s: 'Straße', l: 'Straße', r: '', p: false, lvl: 'A1', vid: 'de:Straße' },
              { s: 'ist', l: 'sein', r: '', p: false, lvl: 'A1', vid: 'de:sein' },
              { s: 'groß', l: 'groß', r: '', p: false, lvl: 'A1', vid: 'de:groß' },
              { s: ',', l: ',', r: '', p: true, lvl: null, vid: null },
              { s: 'weil', l: 'weil', r: '', p: false, lvl: 'A2', vid: 'de:weil' },
              { s: 'viele', l: 'viel', r: '', p: false, lvl: 'A1', vid: 'de:viel' },
              { s: 'Menschen', l: 'Mensch', r: '', p: false, lvl: 'A1', vid: 'de:Mensch' },
              { s: 'lernen', l: 'lernen', r: '', p: false, lvl: 'A1', vid: 'de:lernen' },
              { s: '.', l: '.', r: '', p: true, lvl: null, vid: null },
            ],
          },
        ],
      },
    ],
  };
}

describe('German core support', () => {
  test('getVoiceLanguage maps de to de-DE', () => {
    expect(getVoiceLanguage('de')).toBe('de-DE');
  });

  test('withBackgroundTts Kotlin sources contain Locale.GERMANY and Locale.GERMAN for de', () => {
    const files = withBackgroundTts.getKotlinSourceFiles() as Record<string, string>;
    const combined = Object.values(files).join('\n');
    expect(combined).toContain('lower.startsWith("de")');
    expect(combined).toContain('Locale.GERMANY');
    expect(combined).toContain('Locale.GERMAN');
  });

  test('titleTokenizer handles umlauts, eszett, Mediopunkt, spaces, numbers, and punctuation', () => {
    const article = makeGermanSampleArticle();
    const vocabMap = new Map<string, VocabEntry>([
      [
        'de:groß',
        {
          lemma: 'groß',
          language: 'de',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: 'A1',
          pos: 'adj',
          meanings_vi: ['lớn'],
          meanings_en: ['big'],
        },
      ],
    ]);

    const titleSent = buildTitleSentence(article, vocabMap);
    const words = titleSent.tokens.filter((t) => !t.p);
    expect(words.map((t) => t.s)).toEqual([
      'Große',
      'Straße',
      'und',
      'Computer·programmen',
    ]);
    // Reused body token for Straße
    const strasseTok = words.find((t) => t.s === 'Straße');
    expect(strasseTok?.vid).toBe('de:Straße');
    expect(strasseTok?.lvl).toBe('A1');
    // Fallback token for Mediopunkt word keeps surface intact
    const compTok = words.find((t) => t.s === 'Computer·programmen');
    expect(compTok?.vid).toBe('de:Computer·programmen');
    // Space, digits, and punctuation are marked non-interactive (p: true)
    expect(titleSent.tokens.find((t) => t.s === '2026')?.p).toBe(true);
    expect(titleSent.tokens.find((t) => t.s === '!')?.p).toBe(true);
    expect(titleSent.tokens.some((t) => t.p && t.s === ' ')).toBe(true);
  });

  test('tokenNavigation skips spaces, numbers, and punctuation for German text and highlights de: tokens', () => {
    const article = makeGermanSampleArticle();
    const titleSent = buildTitleSentence(article);
    const hidden = new Set<string>();

    expect(
      isTokenHighlighted(
        { s: 'Bürger·haus', l: 'Bürgerhaus', r: '', p: false, lvl: null, vid: 'de:Bürgerhaus' },
        'level',
        hidden
      )
    ).toBe(true);
    expect(
      isTokenHighlighted(
        { s: 'Bürger·haus', l: 'Bürgerhaus', r: '', p: false, lvl: null, vid: 'de:Bürgerhaus' },
        'level',
        new Set(['other'])
      )
    ).toBe(false);

    // Navigate forward across spaces and '2026!' from 'und' into 'Computer·programmen' then body 'Die'
    const undIdx = titleSent.tokens.findIndex((t) => t.s === 'und');
    const step1 = findAdjacentInteractiveToken(
      article.paragraphs,
      { paraListIdx: -1, sentIdx: 0, tokIdx: undIdx, tokenKey: `title:${undIdx}` },
      1,
      titleSent
    );
    expect(step1?.token.s).toBe('Computer·programmen');

    const step2 = findAdjacentInteractiveToken(
      article.paragraphs,
      step1!.pos,
      1,
      titleSent
    );
    expect(step2?.token.s).toBe('Die');
    expect(step2?.pos.paraListIdx).toBe(0);

    // Navigate backward from 'Die' back into last German word 'Computer·programmen' (skipping ' 2026!')
    const back = findAdjacentInteractiveToken(
      article.paragraphs,
      step2!.pos,
      -1,
      titleSent
    );
    expect(back?.token.s).toBe('Computer·programmen');
    expect(back?.pos.paraListIdx).toBe(-1);

    // Also skip comma in body: 'groß' -> 'weil'
    const grossIdx = article.paragraphs[0].sentences[0].tokens.findIndex((t) => t.s === 'groß');
    const skipComma = findAdjacentInteractiveToken(
      article.paragraphs,
      { paraListIdx: 0, sentIdx: 0, tokIdx: grossIdx, tokenKey: `0:0:${grossIdx}` },
      1,
      titleSent
    );
    expect(skipComma?.token.s).toBe('weil');
  });

  test('buildOfflineSentenceAnalysis detects German grammar rules', () => {
    const sent: Sentence = makeGermanSampleArticle().paragraphs[0].sentences[0];
    const analysis = buildOfflineSentenceAnalysis(sent, 'de', 'de');
    expect(analysis.source).toBe('offline');
    expect(analysis.reading_full).toBe(sent.text);
    expect(analysis.grammar_points.some((g) => g.pattern.toLowerCase().includes('weil'))).toBe(true);
  });

  test('ensureDefaultDecks seeds deck_de_default once for existing DBs and does not resurrect after delete', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    // Simulate a legacy DB that already has JA/ZH decks and NO seeded_de_deck_v1 flag
    await db.execAsync(SCHEMA_SQL);
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO decks (id, name, description, language, config_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [DEFAULT_DECK_IDS.JAPANESE, 'Tiếng Nhật', '', 'ja', '{}', now, now]
    );
    await db.runAsync(
      `INSERT INTO decks (id, name, description, language, config_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [DEFAULT_DECK_IDS.CHINESE, 'Tiếng Trung', '', 'zh', '{}', now, now]
    );

    const repo = new AppRepository(db);
    await repo.initialize();

    const deDeck = await repo.getDeckById(DEFAULT_DECK_IDS.GERMAN);
    expect(deDeck).not.toBeNull();
    expect(deDeck?.language).toBe('de');

    const flagRow = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      ['seeded_de_deck_v1']
    );
    expect(flagRow?.value).toBe('true');

    // User deletes the German default deck
    await repo.deleteDeck(DEFAULT_DECK_IDS.GERMAN);
    expect(await repo.getDeckById(DEFAULT_DECK_IDS.GERMAN)).toBeNull();

    // Re-initialize MUST NOT resurrect it
    await repo.initialize();
    expect(await repo.getDeckById(DEFAULT_DECK_IDS.GERMAN)).toBeNull();
  });

  test('searchVocab keeps German Latin/umlaut words and filters digits', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    const pack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_de_test',
      generated_at: '2026-12-31T08:00:00Z',
      articles: [makeGermanSampleArticle()],
      vocab: {
        'de:Straße': {
          lemma: 'Straße',
          language: 'de',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: 'A1',
          pos: 'noun',
          meanings_vi: ['đường phố'],
          meanings_en: ['street'],
        },
        'de:groß': {
          lemma: 'groß',
          language: 'de',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: 'A1',
          pos: 'adj',
          meanings_vi: ['lớn'],
          meanings_en: ['big'],
        },
        'de:Büro': {
          lemma: 'Büro',
          language: 'de',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: 'A2',
          pos: 'noun',
          meanings_vi: ['văn phòng'],
          meanings_en: ['office'],
        },
        'de:2026': {
          lemma: '2026',
          language: 'de',
          reading: '',
          simplified: null,
          traditional: null,
          han_viet: '',
          level: null,
          pos: 'number',
          meanings_vi: [],
          meanings_en: [],
        },
      },
    };
    await repo.upsertContentPack(pack, {
      date: '2026-12-31',
      sha256: 'abc',
      sizeBytes: 123,
    });

    const deWords = await repo.searchVocab({ language: 'de' });
    const lemmas = deWords.map((w) => w.lemma);
    expect(lemmas).toContain('Straße');
    expect(lemmas).toContain('groß');
    expect(lemmas).toContain('Büro');
    expect(lemmas).not.toContain('2026');

    const searchHit = await repo.searchVocab({ language: 'de', search: 'Büro' });
    expect(searchHit.map((w) => w.lemma)).toEqual(['Büro']);
  });
});

describe('Gemini multi-key management, rotation, and resumable batch analysis', () => {
  beforeEach(() => {
    clearGeminiModelCache();
  });

  test('geminiApiKeys migration, multi-key persistence, and resolveGeminiKeyList dedupe/trim', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    // Simulate legacy single geminiApiKey stored directly in settings
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('geminiApiKey', '  legacy-key-123  ')"
    );
    const migrated = await repo.getSettings();
    expect(migrated.geminiApiKey).toBe('legacy-key-123');
    expect(migrated.geminiApiKeys).toEqual([
      { id: 'legacy_1', label: 'Key 1', key: 'legacy-key-123' },
    ]);

    // Saving multiple keys persists all and syncs legacy geminiApiKey to key[0]
    const saved = await repo.updateSettings({
      geminiApiKeys: [
        { id: 'k1', label: 'Primary', key: '  AIza-one  ' },
        { id: 'k2', label: 'Backup', key: 'AIza-two' },
        { id: 'k3', label: 'Dup', key: 'AIza-one' },
        { id: 'k4', label: 'Empty', key: '   ' },
      ],
    });
    expect(saved.geminiApiKeys).toEqual([
      { id: 'k1', label: 'Primary', key: 'AIza-one' },
      { id: 'k2', label: 'Backup', key: 'AIza-two' },
    ]);
    expect(saved.geminiApiKey).toBe('AIza-one');

    // Reload from DB confirms persistence
    const reloaded = await repo.getSettings();
    expect(reloaded.geminiApiKeys).toHaveLength(2);
    expect(reloaded.geminiApiKey).toBe('AIza-one');

    // resolveGeminiKeyList deduplicates & trims and falls back to legacy
    expect(
      resolveGeminiKeyList({
        geminiApiKeys: [
          { id: 'a', label: 'A', key: '  k-alpha ' },
          { id: 'b', label: 'B', key: 'k-alpha' },
          { id: 'c', label: 'C', key: ' k-beta ' },
          { id: 'd', label: 'D', key: '' },
        ],
        geminiApiKey: 'ignored-legacy',
      })
    ).toEqual([
      { id: 'a', label: 'A', key: 'k-alpha' },
      { id: 'c', label: 'C', key: 'k-beta' },
    ]);

    expect(
      resolveGeminiKeyList({
        geminiApiKeys: [],
        geminiApiKey: '  only-legacy  ',
      })
    ).toEqual([{ id: 'legacy_1', label: 'Key 1', key: 'only-legacy' }]);
  });

  test('isGeminiQuotaError distinguishes quota errors from non-quota errors', () => {
    expect(isGeminiQuotaError({ status: 429 })).toBe(true);
    expect(isGeminiQuotaError({ code: 429 })).toBe(true);
    expect(isGeminiQuotaError({ code: 'RESOURCE_EXHAUSTED' })).toBe(true);
    expect(isGeminiQuotaError({ isQuotaError: true })).toBe(true);
    expect(isGeminiQuotaError(new Error('HTTP 429 RESOURCE_EXHAUSTED'))).toBe(true);
    expect(isGeminiQuotaError(new Error('You exceeded your current quota'))).toBe(true);
    expect(isGeminiQuotaError(new Error('Quota exceeded for metric'))).toBe(true);
    expect(isGeminiQuotaError('Too many requests')).toBe(true);

    expect(isGeminiQuotaError({ status: 400, message: 'Invalid argument' })).toBe(false);
    expect(isGeminiQuotaError({ status: 401, message: 'Unauthorized key' })).toBe(false);
    expect(isGeminiQuotaError(new Error('Network timeout'))).toBe(false);
    expect(isGeminiQuotaError(null)).toBe(false);
  });

  test('analyzeSentenceWithKeyRotation rotates on 429 and stops cleanly when all keys exhausted', async () => {
    const keys = [
      { id: 'k1', label: 'Key 1', key: 'key-one' },
      { id: 'k2', label: 'Key 2', key: 'key-two' },
    ];
    const rotations: Array<{ from: number; to: number }> = [];

    const fetchRotate: typeof fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('key=key-one')) {
        return makeJsonResponse(429, { error: { status: 'RESOURCE_EXHAUSTED' } });
      }
      return makeGeminiSuccessResponse({
        reading_full: 'Das ist ein Test.',
        translation_vi: 'Đây là một bài kiểm tra.',
        grammar_points: [
          { pattern: 'sein + Nominativ', level: 'A1', explanation: 'Câu định nghĩa cơ bản.' },
        ],
      });
    }) as unknown as typeof fetch;

    const okResult = await analyzeSentenceWithKeyRotation({
      sentenceText: 'Das ist ein Test.',
      language: 'de',
      script: 'de',
      keys,
      model: 'gemini-3.8-flash',
      fetchImpl: fetchRotate,
      onKeyRotate: (from, to) => rotations.push({ from, to }),
    });

    expect(okResult.quotaExhausted).toBe(false);
    expect(okResult.analysis?.source).toBe('ai');
    expect(okResult.usedKeyIndex).toBe(1);
    expect(okResult.usedKeyLabel).toBe('Key 2');
    expect(okResult.rotatedCount).toBe(1);
    expect(rotations).toEqual([{ from: 0, to: 1 }]);

    const fetchAll429: typeof fetch = jest.fn(async () =>
      makeJsonResponse(429, { error: { status: 'RESOURCE_EXHAUSTED' } })
    ) as unknown as typeof fetch;

    const exhaustedResult = await analyzeSentenceWithKeyRotation({
      sentenceText: 'Das ist ein Test.',
      language: 'de',
      script: 'de',
      keys,
      model: 'gemini-3.8-flash',
      fetchImpl: fetchAll429,
    });

    expect(exhaustedResult.quotaExhausted).toBe(true);
    expect(exhaustedResult.analysis).toBeNull();
    expect(exhaustedResult.rotatedCount).toBe(1);
  });

  test('analyzeArticleBatchWithAi pauses on quota exhaustion, upserts vocab non-destructively, resumes skipping AI sentences, and does not skip offline analyses', async () => {
    const db = await InMemoryDatabaseAdapter.create();
    const repo = new AppRepository(db);
    await repo.initialize();

    // Pre-seed an existing German vocab word to verify non-destructive meaning merge
    await repo.upsertContentPack(
      {
        schema_version: 1,
        pack_id: 'pack_seed_de',
        generated_at: '2026-12-31T08:00:00Z',
        articles: [],
        vocab: {
          'de:Schule': {
            lemma: 'Schule',
            language: 'de',
            reading: '',
            simplified: null,
            traditional: null,
            han_viet: '',
            level: 'A1',
            pos: 'noun',
            meanings_vi: ['trường học'],
            meanings_en: ['school'],
          },
        },
      },
      { date: '2026-12-31', sha256: 'seedde', sizeBytes: 10 }
    );

    const sentences = Array.from({ length: 10 }, (_, idx) => {
      const text = `Satz Nummer ${idx + 1} in der Schule.`;
      return {
        sentenceKey: makeSentenceAnalysisKey('de', text),
        sentenceText: text,
        existingTranslationVi: `Câu số ${idx + 1} ở trường học.`,
      };
    });

    // Store an OFFLINE (non-AI) sentence analysis on sentence 4 to verify it is NOT skipped
    await repo.saveSentenceAnalysis(
      sentences[3].sentenceKey,
      sentences[3].sentenceText,
      'de',
      'de',
      {
        reading_full: sentences[3].sentenceText,
        translation_vi: sentences[3].existingTranslationVi,
        clauses: [],
        grammar_points: [],
        source: 'offline',
      }
    );
    const initiallyAi = await repo.getAnalyzedSentenceKeys(
      sentences.map((s) => s.sentenceKey)
    );
    expect(initiallyAi.has(sentences[3].sentenceKey)).toBe(false);
    expect(initiallyAi.size).toBe(0);

    const keys = [
      { id: 'k1', label: 'Key 1', key: 'batch-k1' },
      { id: 'k2', label: 'Key 2', key: 'batch-k2' },
    ];

    // Run 1: sentences 1-3 succeed; sentence 4 hits 429 on ALL keys
    const run1Calls: string[] = [];
    const fetchRun1: typeof fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const bodyStr = String(init?.body ?? '');
      const url = String(input);
      run1Calls.push(`${url.includes('batch-k1') ? 'k1' : 'k2'}:${bodyStr}`);

      if (bodyStr.includes('Satz Nummer 4 ')) {
        return makeJsonResponse(429, { error: { status: 'RESOURCE_EXHAUSTED' } });
      }
      const match = bodyStr.match(/Satz Nummer (\d+) /);
      const num = match ? match[1] : '?';
      return makeGeminiSuccessResponse({
        reading_full: `Satz Nummer ${num} in der Schule.`,
        translation_vi: `Bản dịch AI câu ${num}`,
        grammar_points: [
          { pattern: 'in der + Dativ', level: 'A1', explanation: 'Giới từ chỉ nơi chốn với Dativ.' },
        ],
        vocab_items: [
          {
            lemma: 'Schule',
            level: 'A1',
            pos: 'noun',
            meanings_vi: ['trường học', 'ngôi trường'],
            meanings_en: ['school', 'educational institution'],
          },
          {
            lemma: `Wort${num}`,
            level: 'A2',
            pos: 'noun',
            meanings_vi: [`từ mới ${num}`],
            meanings_en: [`word ${num}`],
          },
        ],
      });
    }) as unknown as typeof fetch;

    const res1 = await analyzeArticleBatchWithAi({
      sentences,
      language: 'de',
      script: 'de',
      settings: {
        geminiApiKeys: keys,
        geminiApiKey: keys[0].key,
        geminiModel: 'gemini-3.8-flash',
      },
      repo,
      fetchImpl: fetchRun1,
    });

    expect(res1.status).toBe('quota_exhausted');
    expect(res1.newlyAnalyzed).toBe(3);
    expect(res1.completed).toBe(3);
    expect(res1.skippedAlreadyAi).toBe(0);
    expect(res1.total).toBe(10);

    // Verify 3 AI analyses persisted and offline sentence 4 is still NOT marked as AI
    const aiAfterRun1 = await repo.getAnalyzedSentenceKeys(
      sentences.map((s) => s.sentenceKey)
    );
    expect(aiAfterRun1.size).toBe(3);
    expect(aiAfterRun1.has(sentences[0].sentenceKey)).toBe(true);
    expect(aiAfterRun1.has(sentences[1].sentenceKey)).toBe(true);
    expect(aiAfterRun1.has(sentences[2].sentenceKey)).toBe(true);
    expect(aiAfterRun1.has(sentences[3].sentenceKey)).toBe(false);

    // Verify vocab non-destructively merged meanings for Schule and inserted Wort1..3
    const schule = await repo.getVocabById('de:Schule');
    expect(schule?.meanings_vi).toEqual(['trường học', 'ngôi trường']);
    expect(schule?.meanings_en).toEqual(['school', 'educational institution']);
    expect((await repo.getVocabById('de:Wort1'))?.meanings_vi).toEqual(['từ mới 1']);
    expect((await repo.getVocabById('de:Wort3'))?.meanings_vi).toEqual(['từ mới 3']);
    expect(await repo.getVocabById('de:Wort4')).toBeNull();

    // Run 2 (resume): healthy key ONLY called for sentences 4-10 (7 calls)
    const run2SentenceNums: number[] = [];
    const fetchRun2: typeof fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyStr = String(init?.body ?? '');
      const match = bodyStr.match(/Satz Nummer (\d+) /);
      const num = match ? Number(match[1]) : -1;
      run2SentenceNums.push(num);
      return makeGeminiSuccessResponse({
        reading_full: `Satz Nummer ${num} in der Schule.`,
        translation_vi: `Bản dịch AI câu ${num}`,
        grammar_points: [
          { pattern: 'in der + Dativ', level: 'A1', explanation: 'Giới từ chỉ nơi chốn với Dativ.' },
        ],
        vocab_items: [
          {
            lemma: `Wort${num}`,
            level: 'A2',
            pos: 'noun',
            meanings_vi: [`từ mới ${num}`],
            meanings_en: [`word ${num}`],
          },
        ],
      });
    }) as unknown as typeof fetch;

    const res2 = await analyzeArticleBatchWithAi({
      sentences,
      language: 'de',
      script: 'de',
      settings: {
        geminiApiKeys: [{ id: 'k3', label: 'Fresh Key', key: 'fresh-k3' }],
        geminiApiKey: 'fresh-k3',
        geminiModel: 'gemini-3.8-flash',
      },
      repo,
      fetchImpl: fetchRun2,
    });

    expect(res2.status).toBe('completed');
    expect(res2.skippedAlreadyAi).toBe(3);
    expect(res2.newlyAnalyzed).toBe(7);
    expect(res2.completed).toBe(10);
    expect(run2SentenceNums).toEqual([4, 5, 6, 7, 8, 9, 10]);

    const aiAfterRun2 = await repo.getAnalyzedSentenceKeys(
      sentences.map((s) => s.sentenceKey)
    );
    expect(aiAfterRun2.size).toBe(10);
    expect((await repo.getVocabById('de:Wort10'))?.meanings_en).toEqual(['word 10']);
  });
});

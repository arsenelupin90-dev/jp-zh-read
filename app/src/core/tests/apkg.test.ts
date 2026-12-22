import JSZip from 'jszip';
import { createSqlJsFileCodec } from '../db/inMemoryAdapter';
import { exportDeckToApkgBytes, importApkgBytes } from '../srs/apkg';
import { DEFAULT_DECK_CONFIG } from '../srs/sm2';
import { createEmptyCard } from '../srs/scheduler';
import { Card, Deck } from '../types';

describe('Anki .apkg Export / Import Round-Trip', () => {
  test('exports real SQLite collection.anki2 + media "{}" and re-imports faithfully', async () => {
    const codec = createSqlJsFileCodec();
    const now = new Date('2026-12-22T09:00:00Z').getTime();

    const deck: Deck = {
      id: 'deck_apkg_test',
      name: 'Báo Nhật N2',
      description: 'Từ vựng chọn lọc từ Asahi Shimbun',
      language: 'ja',
      config: {
        ...DEFAULT_DECK_CONFIG,
        algorithm: 'fsrs',
        desiredRetention: 0.92,
        newCardsPerDay: 15,
      },
      createdAt: now,
      updatedAt: now,
    };

    const card1: Card = {
      ...createEmptyCard(
        {
          deckId: deck.id,
          vocabId: 'ja:経済',
          language: 'ja',
          script: 'ja',
          frontWord: '経済',
          reading: 'けいざい',
          hanViet: 'KINH TẾ',
          level: 'N3',
          pos: 'noun',
          meaningsVi: ['kinh tế'],
          meaningsEn: ['economy', 'economics'],
          exampleSentence: '地方の経済を活性化することが目的です。',
          exampleTranslationVi: 'Mục tiêu là kích hoạt kinh tế địa phương.',
          sourceArticleTitle: '朝日新聞 — 再生可能エネルギーの利用が全国で拡大',
        },
        deck.config,
        'c1',
        now
      ),
      state: 'review',
      intervalDays: 12,
      easeFactor: 2.65,
      stability: 11.8,
      difficulty: 4.9,
      reps: 5,
      lapses: 1,
      dueAt: now + 5 * 86_400_000,
    };

    const card2: Card = createEmptyCard(
      {
        deckId: deck.id,
        vocabId: 'zh:经济',
        language: 'zh',
        script: 'zh-Hant',
        frontWord: '經濟',
        simplified: '经济',
        traditional: '經濟',
        reading: 'jīng jì',
        hanViet: 'KINH TẾ',
        level: 'HSK3',
        pos: 'noun',
        meaningsVi: ['kinh tế'],
        meaningsEn: ['economy'],
        exampleSentence: '希望提升學生的經濟視野。',
        exampleTranslationVi: 'Hy vọng nâng cao tầm nhìn kinh tế của học sinh.',
        sourceArticleTitle: '联合报 — 校園推廣數位閱讀',
      },
      deck.config,
      'c2',
      now
    );

    const apkgBytes = await exportDeckToApkgBytes(deck, [card1, card2], codec, now);
    expect(apkgBytes.byteLength).toBeGreaterThan(200);

    // Verify archive structure matches Anki .apkg spec
    const zip = await JSZip.loadAsync(apkgBytes);
    expect(zip.file('collection.anki2')).not.toBeNull();
    expect(zip.file('media')).not.toBeNull();
    expect(await zip.file('media')!.async('string')).toBe('{}');

    // Re-import round-trip
    const imported = await importApkgBytes(apkgBytes, codec, undefined, now);
    expect(imported.deckName).toBe('Báo Nhật N2');
    expect(imported.config.desiredRetention).toBeCloseTo(0.92, 2);
    expect(imported.config.newCardsPerDay).toBe(15);
    expect(imported.cards).toHaveLength(2);

    const imp1 = imported.cards[0];
    expect(imp1.frontWord).toBe('経済');
    expect(imp1.reading).toBe('けいざい');
    expect(imp1.hanViet).toBe('KINH TẾ');
    expect(imp1.level).toBe('N3');
    expect(imp1.meaningsVi).toEqual(['kinh tế']);
    expect(imp1.meaningsEn).toEqual(['economy', 'economics']);
    expect(imp1.exampleSentence).toContain('地方の経済');
    expect(imp1.state).toBe('review');
    expect(imp1.intervalDays).toBe(12);
    expect(imp1.easeFactor).toBeCloseTo(2.65, 2);
    expect(imp1.stability).toBeCloseTo(11.8, 1);
    expect(imp1.difficulty).toBeCloseTo(4.9, 1);
    expect(imp1.reps).toBe(5);
    expect(imp1.lapses).toBe(1);

    const imp2 = imported.cards[1];
    expect(imp2.frontWord).toBe('經濟');
    expect(imp2.simplified).toBe('经济');
    expect(imp2.traditional).toBe('經濟');
    expect(imp2.script).toBe('zh-Hant');
    expect(imp2.state).toBe('new');
  });
});

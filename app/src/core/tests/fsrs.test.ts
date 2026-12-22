import {
  DEFAULT_DECK_CONFIG,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '../srs/sm2';
import {
  DEFAULT_FSRS_WEIGHTS,
  computeRetrievability,
  initialDifficulty,
  initialStability,
  nextIntervalFromStability,
  reviewCardFSRS,
} from '../srs/fsrs';
import { createEmptyCard } from '../srs/scheduler';

describe('FSRS-4.5/5 Scheduler', () => {
  const baseNow = new Date('2026-12-22T10:00:00Z').getTime();

  function makeNewCard() {
    return createEmptyCard(
      {
        deckId: 'deck_fsrs',
        language: 'zh',
        frontWord: '人工智能',
        reading: 'rén gōng zhì néng',
        hanViet: 'NHÂN CÔNG TRÍ NĂNG',
        meaningsVi: ['trí tuệ nhân tạo'],
      },
      DEFAULT_DECK_CONFIG,
      'card_fsrs_1',
      baseNow
    );
  }

  test('retrievability curve equals 1.0 at t=0 and 0.9 at t=S', () => {
    expect(computeRetrievability(0, 10)).toBeCloseTo(1.0, 5);
    expect(computeRetrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(computeRetrievability(30, 10)).toBeLessThan(0.9);
  });

  test('higher desiredRetention yields shorter scheduled intervals', () => {
    const s = 15;
    const i75 = nextIntervalFromStability(s, 0.75);
    const i90 = nextIntervalFromStability(s, 0.9);
    const i95 = nextIntervalFromStability(s, 0.95);
    expect(i95).toBeLessThan(i90);
    expect(i90).toBeLessThan(i75);
    expect(i90).toBe(15); // R(S, S) = 0.9 -> interval equals S
  });

  test('initial stability increases and difficulty decreases with higher rating', () => {
    const s1 = initialStability(1, DEFAULT_FSRS_WEIGHTS);
    const s2 = initialStability(2, DEFAULT_FSRS_WEIGHTS);
    const s3 = initialStability(3, DEFAULT_FSRS_WEIGHTS);
    const s4 = initialStability(4, DEFAULT_FSRS_WEIGHTS);
    expect(s1).toBeLessThan(s2);
    expect(s2).toBeLessThan(s3);
    expect(s3).toBeLessThan(s4);

    const d1 = initialDifficulty(1, DEFAULT_FSRS_WEIGHTS);
    const d4 = initialDifficulty(4, DEFAULT_FSRS_WEIGHTS);
    expect(d1).toBeGreaterThan(d4);
    expect(d1).toBeLessThanOrEqual(10);
    expect(d4).toBeGreaterThanOrEqual(1);
  });

  test('handles new card learning steps and Easy immediate graduation', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      algorithm: 'fsrs' as const,
      learningSteps: [1, 10],
      desiredRetention: 0.9,
    };
    const card0 = makeNewCard();

    const again = reviewCardFSRS(card0, 1, config, baseNow);
    expect(again.card.state).toBe('learning');
    expect(again.card.dueAt).toBe(baseNow + 1 * MS_PER_MINUTE);
    expect(again.card.stability).toBeCloseTo(DEFAULT_FSRS_WEIGHTS[0], 3);

    const easy = reviewCardFSRS(card0, 4, config, baseNow);
    expect(easy.card.state).toBe('review');
    expect(easy.card.intervalDays).toBeGreaterThan(10);
    expect(easy.card.stability).toBeCloseTo(DEFAULT_FSRS_WEIGHTS[3], 3);
  });

  test('review ratings preserve Hard <= Good < Easy and Again triggers lapse/relearn', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      algorithm: 'fsrs' as const,
      desiredRetention: 0.9,
      relearningSteps: [10],
      leechThreshold: 4,
    };
    const reviewCard = {
      ...makeNewCard(),
      state: 'review' as const,
      stability: 10,
      difficulty: 5.5,
      intervalDays: 10,
      reps: 3,
      lapses: 3,
      lastReviewAt: baseNow - 10 * MS_PER_DAY,
    };

    const again = reviewCardFSRS(reviewCard, 1, config, baseNow);
    const hard = reviewCardFSRS(reviewCard, 2, config, baseNow);
    const good = reviewCardFSRS(reviewCard, 3, config, baseNow);
    const easy = reviewCardFSRS(reviewCard, 4, config, baseNow);

    expect(again.card.state).toBe('relearning');
    expect(again.card.lapses).toBe(4);
    expect(again.card.isLeech).toBe(true);
    expect(again.card.stability).toBeLessThan(reviewCard.stability);

    expect(hard.card.stability).toBeGreaterThan(reviewCard.stability);
    expect(good.card.stability).toBeGreaterThan(hard.card.stability);
    expect(easy.card.stability).toBeGreaterThan(good.card.stability);

    expect(hard.card.intervalDays).toBeLessThanOrEqual(good.card.intervalDays);
    expect(good.card.intervalDays).toBeLessThan(easy.card.intervalDays);
  });
});

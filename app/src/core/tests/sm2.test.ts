import {
  DEFAULT_DECK_CONFIG,
  reviewCardSM2,
  MIN_EASE_FACTOR,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '../srs/sm2';
import { createEmptyCard } from '../srs/scheduler';

describe('Anki SM-2 Scheduler', () => {
  const baseNow = new Date('2026-12-22T10:00:00Z').getTime();

  function makeNewCard() {
    return createEmptyCard(
      {
        deckId: 'deck_test',
        language: 'ja',
        frontWord: '経済',
        reading: 'けいざい',
        hanViet: 'KINH TẾ',
        meaningsVi: ['kinh tế'],
      },
      DEFAULT_DECK_CONFIG,
      'card_sm2_1',
      baseNow
    );
  }

  test('walks through learning steps [1, 10] and graduates to review', () => {
    const config = { ...DEFAULT_DECK_CONFIG, algorithm: 'sm2' as const, learningSteps: [1, 10] };
    const card0 = makeNewCard();

    // Again -> step 0, 1 minute
    const again = reviewCardSM2(card0, 1, config, baseNow);
    expect(again.card.state).toBe('learning');
    expect(again.card.stepIndex).toBe(0);
    expect(again.card.dueAt).toBe(baseNow + 1 * MS_PER_MINUTE);

    // Hard on step 0 with [1, 10] -> avg ~ 6 min
    const hard = reviewCardSM2(card0, 2, config, baseNow);
    expect(hard.card.state).toBe('learning');
    expect(hard.card.dueAt).toBe(baseNow + 6 * MS_PER_MINUTE);

    // Good on step 0 -> step 1, 10 min
    const good1 = reviewCardSM2(card0, 3, config, baseNow);
    expect(good1.card.state).toBe('learning');
    expect(good1.card.stepIndex).toBe(1);
    expect(good1.card.dueAt).toBe(baseNow + 10 * MS_PER_MINUTE);

    // Good on step 1 -> graduate to review, 1 day
    const good2 = reviewCardSM2(good1.card, 3, config, baseNow + 10 * MS_PER_MINUTE);
    expect(good2.card.state).toBe('review');
    expect(good2.card.intervalDays).toBe(config.graduatingIntervalDays);
    expect(good2.card.easeFactor).toBe(config.startingEase);

    // Easy on new card -> immediately graduate to 4 days
    const easy = reviewCardSM2(card0, 4, config, baseNow);
    expect(easy.card.state).toBe('review');
    expect(easy.card.intervalDays).toBe(config.easyIntervalDays);
  });

  test('adjusts ease factor and intervals on review ratings (Hard/Good/Easy)', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      algorithm: 'sm2' as const,
      intervalModifier: 1.0,
      startingEase: 2.5,
      easyBonus: 1.3,
      hardIntervalMultiplier: 1.2,
    };
    const reviewCard = {
      ...makeNewCard(),
      state: 'review' as const,
      intervalDays: 10,
      easeFactor: 2.5,
      reps: 3,
      lastReviewAt: baseNow - 10 * MS_PER_DAY,
    };

    const hard = reviewCardSM2(reviewCard, 2, config, baseNow);
    const good = reviewCardSM2(reviewCard, 3, config, baseNow);
    const easy = reviewCardSM2(reviewCard, 4, config, baseNow);

    expect(hard.card.easeFactor).toBeCloseTo(2.35, 3);
    expect(good.card.easeFactor).toBeCloseTo(2.5, 3);
    expect(easy.card.easeFactor).toBeCloseTo(2.65, 3);

    expect(hard.card.intervalDays).toBe(12);
    expect(good.card.intervalDays).toBe(25);
    expect(easy.card.intervalDays).toBe(Math.round(10 * 2.65 * 1.3));
    expect(hard.card.intervalDays).toBeLessThan(good.card.intervalDays);
    expect(good.card.intervalDays).toBeLessThan(easy.card.intervalDays);
  });

  test('applies interval modifier and respects minimum ease floor 1.3', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      algorithm: 'sm2' as const,
      intervalModifier: 0.8,
      relearningSteps: [],
      minIntervalDays: 1,
    };
    const card = {
      ...makeNewCard(),
      state: 'review' as const,
      intervalDays: 10,
      easeFactor: 1.35,
      reps: 5,
      lastReviewAt: baseNow - 10 * MS_PER_DAY,
    };

    const lapse = reviewCardSM2(card, 1, config, baseNow);
    expect(lapse.card.easeFactor).toBe(MIN_EASE_FACTOR);
    expect(lapse.card.lapses).toBe(1);
    expect(lapse.card.intervalDays).toBe(1);

    const good = reviewCardSM2({ ...card, easeFactor: 2.5 }, 3, config, baseNow);
    expect(good.card.intervalDays).toBe(20); // 10 * 2.5 * 0.8 = 20
  });

  test('detects leech when lapses reach leechThreshold', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      algorithm: 'sm2' as const,
      leechThreshold: 3,
      relearningSteps: [10],
    };
    let card = {
      ...makeNewCard(),
      state: 'review' as const,
      intervalDays: 6,
      easeFactor: 2.5,
      reps: 4,
      lapses: 2,
      lastReviewAt: baseNow - 6 * MS_PER_DAY,
    };

    const outcome = reviewCardSM2(card, 1, config, baseNow);
    expect(outcome.card.lapses).toBe(3);
    expect(outcome.card.isLeech).toBe(true);
    expect(outcome.wasLeech).toBe(true);
    expect(outcome.card.state).toBe('relearning');
    expect(outcome.card.dueAt).toBe(baseNow + 10 * MS_PER_MINUTE);
  });
});

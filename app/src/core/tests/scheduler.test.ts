import {
  DEFAULT_DECK_CONFIG,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '../srs/sm2';
import {
  buildStudyQueue,
  createEmptyCard,
  parseStepsString,
  previewIntervals,
  reviewCard,
} from '../srs/scheduler';
import { ReviewLog } from '../types';

describe('Unified Scheduler & Daily Limits', () => {
  const now = new Date('2026-12-22T12:00:00Z').getTime();

  test('enforces newCardsPerDay and maxReviewsPerDay and orders learning -> review -> new', () => {
    const config = {
      ...DEFAULT_DECK_CONFIG,
      newCardsPerDay: 2,
      maxReviewsPerDay: 2,
    };

    const learningCard = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'L1' }, config, 'L1', now - 10000),
      state: 'learning' as const,
      dueAt: now - 2 * MS_PER_MINUTE,
    };
    const futureLearningCard = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'L2' }, config, 'L2', now - 10000),
      state: 'learning' as const,
      dueAt: now + 5 * MS_PER_MINUTE,
    };
    const rev1 = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'R1' }, config, 'R1', now - 50000),
      state: 'review' as const,
      dueAt: now - 2 * MS_PER_DAY,
      intervalDays: 5,
    };
    const rev2 = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'R2' }, config, 'R2', now - 40000),
      state: 'review' as const,
      dueAt: now - 1 * MS_PER_DAY,
      intervalDays: 5,
    };
    const rev3 = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'R3' }, config, 'R3', now - 30000),
      state: 'review' as const,
      dueAt: now - 1000,
      intervalDays: 5,
    };
    const n1 = createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'N1' }, config, 'N1', now - 3000);
    const n2 = createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'N2' }, config, 'N2', now - 2000);
    const n3 = createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'N3' }, config, 'N3', now - 1000);
    const suspended = {
      ...createEmptyCard({ deckId: 'd1', language: 'ja', frontWord: 'S1' }, config, 'S1', now - 9000),
      suspended: true,
    };

    const logsToday: ReviewLog[] = [
      {
        id: 'log_1',
        cardId: 'prev_new',
        deckId: 'd1',
        rating: 3,
        algorithm: 'fsrs',
        stateBefore: 'new',
        stateAfter: 'learning',
        intervalBeforeDays: 0,
        intervalAfterDays: 0.01,
        easeBefore: 2.5,
        easeAfter: 2.5,
        stabilityBefore: 0,
        stabilityAfter: 3,
        difficultyBefore: 0,
        difficultyAfter: 5,
        elapsedDays: 0,
        reviewedAt: now - 30 * MS_PER_MINUTE,
      },
    ];

    const queue = buildStudyQueue(
      [n3, rev3, futureLearningCard, n1, suspended, rev1, learningCard, n2, rev2],
      config,
      logsToday,
      now
    );

    // 1 new already studied today out of limit 2 => only 1 new left
    expect(queue.stats.learningDue).toBe(1);
    expect(queue.stats.reviewRemaining).toBe(2);
    expect(queue.stats.newRemaining).toBe(1);
    expect(queue.stats.totalDue).toBe(4);
    expect(queue.cards.map((c) => c.id)).toEqual(['L1', 'R1', 'R2', 'N1']);
  });

  test('previewIntervals matches actual reviewCard output for both algorithms', () => {
    const card = createEmptyCard(
      { deckId: 'd1', language: 'ja', frontWord: '環境' },
      DEFAULT_DECK_CONFIG,
      'c_preview',
      now
    );

    for (const algorithm of ['fsrs', 'sm2'] as const) {
      const config = { ...DEFAULT_DECK_CONFIG, algorithm };
      const previews = previewIntervals(card, config, now);

      for (const rating of [1, 2, 3, 4] as const) {
        const outcome = reviewCard(card, rating, config, now);
        expect(previews[rating].intervalLabel).toBe(outcome.nextIntervalLabel);
        expect(previews[rating].nextDueAt).toBe(outcome.card.dueAt);
        expect(previews[rating].state).toBe(outcome.card.state);
      }
    }
  });

  test('parseStepsString parses Anki step formats cleanly', () => {
    expect(parseStepsString('1 10 30')).toEqual([1, 10, 30]);
    expect(parseStepsString('1, 15; 60')).toEqual([1, 15, 60]);
    expect(parseStepsString('bad 0 -5 10')).toEqual([10]);
  });
});

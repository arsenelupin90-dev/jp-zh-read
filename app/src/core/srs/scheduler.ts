import {
  Card,
  CreateCardInput,
  DeckConfig,
  IntervalPreview,
  ReviewLog,
  ReviewOutcome,
  ReviewRating,
  StudyQueueResult,
  StudyQueueStats,
} from '../types';
import {
  DEFAULT_DECK_CONFIG,
  MS_PER_MINUTE,
  reviewCardSM2,
} from './sm2';
import { reviewCardFSRS } from './fsrs';

/**
 * Returns local midnight timestamp (start of day) for Anki daily limit accounting.
 */
export function getStartOfLocalDay(timestamp: number = Date.now()): number {
  const d = new Date(timestamp);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function countTodayReviews(
  reviewLogs: ReviewLog[],
  now: number = Date.now()
): { newStudiedToday: number; reviewsDoneToday: number } {
  const startOfDay = getStartOfLocalDay(now);
  let newStudiedToday = 0;
  let reviewsDoneToday = 0;

  for (const log of reviewLogs) {
    if (log.reviewedAt < startOfDay) continue;
    if (log.stateBefore === 'new') {
      newStudiedToday += 1;
    } else if (log.stateBefore === 'review') {
      reviewsDoneToday += 1;
    }
  }

  return { newStudiedToday, reviewsDoneToday };
}

/**
 * Computes Anki-style due counters applying daily limits (newCardsPerDay, maxReviewsPerDay).
 */
export function getStudyQueueStats(
  cards: Card[],
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  reviewLogsToday: ReviewLog[] = [],
  now: number = Date.now()
): StudyQueueStats {
  const { newStudiedToday, reviewsDoneToday } = countTodayReviews(
    reviewLogsToday,
    now
  );

  let availableNew = 0;
  let learningDue = 0;
  let availableReview = 0;

  for (const card of cards) {
    if (card.suspended) continue;
    if (card.state === 'new') {
      availableNew += 1;
    } else if (card.state === 'learning' || card.state === 'relearning') {
      if (card.dueAt <= now) {
        learningDue += 1;
      }
    } else if (card.state === 'review') {
      if (card.dueAt <= now) {
        availableReview += 1;
      }
    }
  }

  const newBudget = Math.max(0, config.newCardsPerDay - newStudiedToday);
  const reviewBudget = Math.max(0, config.maxReviewsPerDay - reviewsDoneToday);

  const newRemaining = Math.min(availableNew, newBudget);
  const reviewRemaining = Math.min(availableReview, reviewBudget);

  return {
    newRemaining,
    learningDue,
    reviewRemaining,
    totalDue: newRemaining + learningDue + reviewRemaining,
    newStudiedToday,
    reviewsDoneToday,
  };
}

/**
 * Builds the ordered study queue:
 * 1. Due learning / relearning cards (urgent, soonest due first)
 * 2. Due review cards capped by maxReviewsPerDay (oldest due first)
 * 3. New cards capped by newCardsPerDay (oldest created first)
 */
export function buildStudyQueue(
  cards: Card[],
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  reviewLogsToday: ReviewLog[] = [],
  now: number = Date.now()
): StudyQueueResult {
  const stats = getStudyQueueStats(cards, config, reviewLogsToday, now);

  const learningCards: Card[] = [];
  const reviewCards: Card[] = [];
  const newCards: Card[] = [];

  for (const card of cards) {
    if (card.suspended) continue;
    if (card.state === 'learning' || card.state === 'relearning') {
      if (card.dueAt <= now) learningCards.push(card);
    } else if (card.state === 'review') {
      if (card.dueAt <= now) reviewCards.push(card);
    } else if (card.state === 'new') {
      newCards.push(card);
    }
  }

  learningCards.sort((a, b) => a.dueAt - b.dueAt);
  reviewCards.sort((a, b) => a.dueAt - b.dueAt);
  newCards.sort((a, b) => a.createdAt - b.createdAt);

  const queue = [
    ...learningCards,
    ...reviewCards.slice(0, stats.reviewRemaining),
    ...newCards.slice(0, stats.newRemaining),
  ];

  return { cards: queue, stats };
}

/**
 * Unified scheduler entry point supporting both FSRS-4.5/5 and classic Anki SM-2.
 */
export function reviewCard(
  card: Card,
  rating: ReviewRating,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  now: number = Date.now()
): ReviewOutcome {
  if (config.algorithm === 'sm2') {
    return reviewCardSM2(card, rating, config, now);
  }
  return reviewCardFSRS(card, rating, config, now);
}

/**
 * Computes exact preview labels and next due timestamps for all 4 Anki buttons.
 */
export function previewIntervals(
  card: Card,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  now: number = Date.now()
): IntervalPreview {
  const ratings: ReviewRating[] = [1, 2, 3, 4];
  const result = {} as IntervalPreview;

  for (const rating of ratings) {
    const outcome = reviewCard(card, rating, config, now);
    const intervalMinutes = Math.max(
      1,
      Math.round((outcome.card.dueAt - now) / MS_PER_MINUTE)
    );
    result[rating] = {
      rating,
      state: outcome.card.state,
      intervalDays: outcome.card.intervalDays,
      intervalMinutes,
      intervalLabel: outcome.nextIntervalLabel,
      nextDueAt: outcome.card.dueAt,
    };
  }

  return result;
}

export function createEmptyCard(
  input: CreateCardInput,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  id?: string,
  now: number = Date.now()
): Card {
  const cardId =
    id ?? `card_${now}_${Math.random().toString(36).slice(2, 9)}`;
  const script =
    input.script ?? (input.language === 'ja' ? 'ja' : 'zh-Hans');

  return {
    id: cardId,
    deckId: input.deckId,
    vocabId: input.vocabId ?? null,
    language: input.language,
    script,
    frontWord: input.frontWord,
    simplified: input.simplified ?? null,
    traditional: input.traditional ?? null,
    reading: input.reading ?? '',
    hanViet: input.hanViet ?? '',
    level: input.level ?? null,
    pos: input.pos ?? '',
    meaningsVi: input.meaningsVi ?? [],
    meaningsEn: input.meaningsEn ?? [],
    exampleSentence: input.exampleSentence ?? '',
    exampleTranslationVi: input.exampleTranslationVi ?? '',
    sourceArticleId: input.sourceArticleId ?? null,
    sourceArticleTitle: input.sourceArticleTitle ?? '',
    state: 'new',
    stepIndex: 0,
    dueAt: now,
    lastReviewAt: null,
    reps: 0,
    lapses: 0,
    suspended: false,
    isLeech: false,
    intervalDays: 0,
    easeFactor: config.startingEase,
    stability: 0,
    difficulty: 0,
    scheduledDays: 0,
    elapsedDays: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/** Parses Anki-style step strings like "1 10" or "1, 10, 30" into positive minute arrays. */
export function parseStepsString(raw: string): number[] {
  const parts = raw
    .trim()
    .split(/[\s,;]+/)
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n > 0);
  return parts;
}

export function formatStepsString(steps: number[]): string {
  return steps.join(' ');
}

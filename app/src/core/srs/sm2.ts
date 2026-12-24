import {
  Card,
  DeckConfig,
  ReviewLog,
  ReviewOutcome,
  ReviewRating,
} from '../types';

export const MS_PER_MINUTE = 60_000;
export const MS_PER_DAY = 86_400_000;
export const MIN_EASE_FACTOR = 1.3;

export const DEFAULT_DECK_CONFIG: DeckConfig = {
  algorithm: 'fsrs',
  newCardsPerDay: 20,
  maxReviewsPerDay: 200,
  learningSteps: [1, 10],
  relearningSteps: [10],
  graduatingIntervalDays: 1,
  easyIntervalDays: 4,
  startingEase: 2.5,
  easyBonus: 1.3,
  hardIntervalMultiplier: 1.2,
  intervalModifier: 1.0,
  minIntervalDays: 1,
  maxIntervalDays: 36500,
  lapseNewIntervalMultiplier: 0.0,
  leechThreshold: 8,
  desiredRetention: 0.9,
  autoPlayFrontAudio: false,
  autoPlayBackAudio: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function formatIntervalFromMinutes(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) {
    return `${safe} phút`;
  }
  const hours = safe / 60;
  if (hours < 24) {
    const rounded = Math.round(hours * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} giờ`;
  }
  const days = safe / 1440;
  if (days < 30) {
    const rounded = Math.round(days);
    return `${Math.max(1, rounded)} ngày`;
  }
  if (days < 365) {
    const months = Math.round((days / 30) * 10) / 10;
    return `${Number.isInteger(months) ? months : months.toFixed(1)} tháng`;
  }
  const years = Math.round((days / 365) * 10) / 10;
  return `${Number.isInteger(years) ? years : years.toFixed(1)} năm`;
}

export function formatInterval(days: number): string {
  return formatIntervalFromMinutes(days * 1440);
}

function getLearningHardMinutes(steps: number[], stepIndex: number): number {
  if (steps.length === 0) return 10;
  if (stepIndex === 0 && steps.length >= 2) {
    return Math.round((steps[0] + steps[1]) / 2);
  }
  if (stepIndex === 0 && steps.length === 1) {
    return Math.round(steps[0] * 1.5);
  }
  return steps[Math.min(stepIndex, steps.length - 1)];
}

function generateLogId(cardId: string, now: number): string {
  return `rev_${cardId}_${now}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Full classic Anki SM-2 algorithm with learning/relearning steps,
 * graduating/easy intervals, ease factor adjustments, interval modifier,
 * minimum/maximum interval clamping, and leech detection.
 */
export function reviewCardSM2(
  card: Card,
  rating: ReviewRating,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  now: number = Date.now()
): ReviewOutcome {
  const prevState = card.state;
  const prevInterval = card.intervalDays;
  const prevEase = card.easeFactor || config.startingEase;
  const prevStability = card.stability;
  const prevDifficulty = card.difficulty;

  const elapsedDays =
    card.lastReviewAt !== null
      ? Math.max(0, (now - card.lastReviewAt) / MS_PER_DAY)
      : 0;

  let nextState = card.state;
  let nextStepIndex = card.stepIndex;
  let nextIntervalDays = card.intervalDays;
  let nextEase = prevEase;
  let nextDueAt = now;
  let nextLapses = card.lapses;
  let nextIsLeech = card.isLeech;
  let wasLeech = false;
  let intervalLabel = '';

  const minIvl = Math.max(1, config.minIntervalDays);
  const maxIvl = Math.max(minIvl, config.maxIntervalDays);
  const ivlMod = Math.max(0.1, config.intervalModifier);

  if (card.state === 'new' || card.state === 'learning') {
    const steps =
      config.learningSteps && config.learningSteps.length > 0
        ? config.learningSteps
        : [1, 10];
    const currentStep = card.state === 'new' ? 0 : Math.min(card.stepIndex, steps.length - 1);

    if (card.state === 'new') {
      nextEase = config.startingEase;
    }

    if (rating === 1) {
      // Again: reset to first learning step
      nextState = 'learning';
      nextStepIndex = 0;
      const mins = steps[0];
      nextDueAt = now + mins * MS_PER_MINUTE;
      nextIntervalDays = round4(mins / 1440);
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 2) {
      // Hard: repeat current step (average of first two steps if on step 0)
      nextState = 'learning';
      nextStepIndex = currentStep;
      const mins = getLearningHardMinutes(steps, currentStep);
      nextDueAt = now + mins * MS_PER_MINUTE;
      nextIntervalDays = round4(mins / 1440);
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 3) {
      // Good: advance to next step or graduate
      const targetStep = currentStep + 1;
      if (targetStep < steps.length) {
        nextState = 'learning';
        nextStepIndex = targetStep;
        const mins = steps[targetStep];
        nextDueAt = now + mins * MS_PER_MINUTE;
        nextIntervalDays = round4(mins / 1440);
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        const grad = clamp(
          Math.round(config.graduatingIntervalDays * ivlMod),
          minIvl,
          maxIvl
        );
        nextIntervalDays = grad;
        nextDueAt = now + grad * MS_PER_DAY;
        intervalLabel = formatInterval(grad);
      }
    } else {
      // Easy: graduate immediately to easy interval
      nextState = 'review';
      nextStepIndex = 0;
      const easy = clamp(
        Math.round(config.easyIntervalDays * ivlMod),
        minIvl,
        maxIvl
      );
      nextIntervalDays = easy;
      nextDueAt = now + easy * MS_PER_DAY;
      intervalLabel = formatInterval(easy);
    }
  } else if (card.state === 'relearning') {
    const steps =
      config.relearningSteps && config.relearningSteps.length > 0
        ? config.relearningSteps
        : [10];
    const currentStep = Math.min(card.stepIndex, steps.length - 1);
    const baseInterval = Math.max(minIvl, Math.round(card.intervalDays));

    if (rating === 1) {
      nextState = 'relearning';
      nextStepIndex = 0;
      const mins = steps[0];
      nextDueAt = now + mins * MS_PER_MINUTE;
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 2) {
      nextState = 'relearning';
      nextStepIndex = currentStep;
      const mins = getLearningHardMinutes(steps, currentStep);
      nextDueAt = now + mins * MS_PER_MINUTE;
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 3) {
      const targetStep = currentStep + 1;
      if (targetStep < steps.length) {
        nextState = 'relearning';
        nextStepIndex = targetStep;
        const mins = steps[targetStep];
        nextDueAt = now + mins * MS_PER_MINUTE;
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        const ivl = clamp(Math.round(baseInterval * ivlMod), minIvl, maxIvl);
        nextIntervalDays = ivl;
        nextDueAt = now + ivl * MS_PER_DAY;
        intervalLabel = formatInterval(ivl);
      }
    } else {
      nextState = 'review';
      nextStepIndex = 0;
      const ivl = clamp(
        Math.round(baseInterval * config.easyBonus * ivlMod),
        minIvl,
        maxIvl
      );
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    }
  } else {
    // Review state (classic Anki SM-2)
    const oldIvl = Math.max(minIvl, card.intervalDays);
    const daysLate = Math.max(0, elapsedDays - oldIvl);

    if (rating === 1) {
      // Lapse!
      nextLapses += 1;
      nextEase = Math.max(MIN_EASE_FACTOR, round4(prevEase - 0.2));
      const newIvl = clamp(
        Math.round(oldIvl * config.lapseNewIntervalMultiplier),
        minIvl,
        maxIvl
      );
      nextIntervalDays = newIvl;

      if (nextLapses >= config.leechThreshold) {
        if (!card.isLeech) {
          wasLeech = true;
        }
        nextIsLeech = true;
      }

      if (config.relearningSteps && config.relearningSteps.length > 0) {
        nextState = 'relearning';
        nextStepIndex = 0;
        const mins = config.relearningSteps[0];
        nextDueAt = now + mins * MS_PER_MINUTE;
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        nextDueAt = now + newIvl * MS_PER_DAY;
        intervalLabel = formatInterval(newIvl);
      }
    } else if (rating === 2) {
      // Hard
      nextEase = Math.max(MIN_EASE_FACTOR, round4(prevEase - 0.15));
      const raw =
        (oldIvl + daysLate / 4) * config.hardIntervalMultiplier * ivlMod;
      const ivl = clamp(Math.max(Math.round(oldIvl) + 1, Math.round(raw)), minIvl, maxIvl);
      nextState = 'review';
      nextStepIndex = 0;
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    } else if (rating === 3) {
      // Good
      nextEase = Math.max(MIN_EASE_FACTOR, round4(prevEase));
      const raw = (oldIvl + daysLate / 2) * nextEase * ivlMod;
      const ivl = clamp(Math.max(Math.round(oldIvl) + 1, Math.round(raw)), minIvl, maxIvl);
      nextState = 'review';
      nextStepIndex = 0;
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    } else {
      // Easy
      nextEase = Math.max(MIN_EASE_FACTOR, round4(prevEase + 0.15));
      const raw = (oldIvl + daysLate) * nextEase * config.easyBonus * ivlMod;
      const ivl = clamp(Math.max(Math.round(oldIvl) + 2, Math.round(raw)), minIvl, maxIvl);
      nextState = 'review';
      nextStepIndex = 0;
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    }
  }

  const updatedCard: Card = {
    ...card,
    state: nextState,
    stepIndex: nextStepIndex,
    dueAt: nextDueAt,
    lastReviewAt: now,
    reps: card.reps + 1,
    lapses: nextLapses,
    isLeech: nextIsLeech,
    intervalDays: nextIntervalDays,
    easeFactor: nextEase,
    scheduledDays: nextState === 'review' ? nextIntervalDays : 0,
    elapsedDays: round4(elapsedDays),
    updatedAt: now,
  };

  const log: ReviewLog = {
    id: generateLogId(card.id, now),
    cardId: card.id,
    deckId: card.deckId,
    rating,
    algorithm: 'sm2',
    stateBefore: prevState,
    stateAfter: nextState,
    intervalBeforeDays: prevInterval,
    intervalAfterDays: nextIntervalDays,
    easeBefore: prevEase,
    easeAfter: nextEase,
    stabilityBefore: prevStability,
    stabilityAfter: updatedCard.stability,
    difficultyBefore: prevDifficulty,
    difficultyAfter: updatedCard.difficulty,
    elapsedDays: round4(elapsedDays),
    reviewedAt: now,
  };

  return {
    card: updatedCard,
    log,
    wasLeech,
    nextIntervalLabel: intervalLabel,
  };
}

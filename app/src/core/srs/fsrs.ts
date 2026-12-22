import {
  Card,
  DeckConfig,
  ReviewLog,
  ReviewOutcome,
  ReviewRating,
} from '../types';
import {
  DEFAULT_DECK_CONFIG,
  MS_PER_DAY,
  MS_PER_MINUTE,
  formatInterval,
  formatIntervalFromMinutes,
} from './sm2';

/**
 * Default FSRS-5 parameters (19 weights).
 * Also supports 17-weight FSRS-4.5 parameter arrays via DeckConfig.fsrsWeights.
 */
export const DEFAULT_FSRS_WEIGHTS: readonly number[] = [
  0.40255, 1.18385, 3.173, 15.69105, // w0..w3: initial stability S0(1..4)
  7.1949, 0.5345, 1.4604, 0.0046,    // w4..w7: difficulty D0 & update
  1.54575, 0.1192, 1.01925,          // w8..w10: recall stability gain
  1.9395, 0.11, 0.29605, 2.2698,     // w11..w14: forget stability
  0.2315, 2.9898,                    // w15: hard penalty, w16: easy bonus
  0.51655, 0.6621,                   // w17..w18: FSRS-5 short-term stability
];

const DECAY = -0.5;
const FACTOR = 19 / 81; // Ensures R(S, S) = 0.9 exactly

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function getWeights(config: DeckConfig): readonly number[] {
  if (config.fsrsWeights && config.fsrsWeights.length >= 17) {
    return config.fsrsWeights;
  }
  return DEFAULT_FSRS_WEIGHTS;
}

/**
 * Forgetting curve: R(t, S) = (1 + FACTOR * t / S)^DECAY
 */
export function computeRetrievability(
  elapsedDays: number,
  stability: number
): number {
  const safeS = Math.max(0.01, stability);
  const safeT = Math.max(0, elapsedDays);
  return Math.pow(1 + (FACTOR * safeT) / safeS, DECAY);
}

/**
 * Initial memory stability S0(G) for rating G in {1,2,3,4}.
 */
export function initialStability(
  rating: ReviewRating,
  weights: readonly number[] = DEFAULT_FSRS_WEIGHTS
): number {
  return Math.max(0.01, weights[rating - 1]);
}

/**
 * Initial memory difficulty D0(G) clamped to [1, 10].
 */
export function initialDifficulty(
  rating: ReviewRating,
  weights: readonly number[] = DEFAULT_FSRS_WEIGHTS
): number {
  const d0 = weights[4] - Math.exp(weights[5] * (rating - 1)) + 1;
  return clamp(d0, 1, 10);
}

function nextDifficulty(
  d: number,
  rating: ReviewRating,
  weights: readonly number[]
): number {
  const deltaD = -weights[6] * (rating - 3);
  const dPrime = d + (deltaD * (10 - d)) / 9;
  const meanReversionTarget = initialDifficulty(4, weights);
  const next = weights[7] * meanReversionTarget + (1 - weights[7]) * dPrime;
  return clamp(next, 1, 10);
}

function nextRecallStability(
  d: number,
  s: number,
  r: number,
  rating: ReviewRating,
  weights: readonly number[]
): number {
  const safeS = Math.max(0.01, s);
  const hardPenalty = rating === 2 ? weights[15] : 1;
  const easyBonus = rating === 4 ? weights[16] : 1;
  const gain =
    Math.exp(weights[8]) *
    (11 - d) *
    Math.pow(safeS, -weights[9]) *
    (Math.exp((1 - r) * weights[10]) - 1) *
    hardPenalty *
    easyBonus;
  return Math.max(0.01, safeS * (1 + gain));
}

function nextForgetStability(
  d: number,
  s: number,
  r: number,
  weights: readonly number[]
): number {
  const safeS = Math.max(0.01, s);
  const forgetS =
    weights[11] *
    Math.pow(d, -weights[12]) *
    (Math.pow(safeS + 1, weights[13]) - 1) *
    Math.exp((1 - r) * weights[14]);
  return Math.max(0.01, Math.min(safeS, forgetS));
}

function shortTermStability(
  s: number,
  rating: ReviewRating,
  weights: readonly number[]
): number {
  if (weights.length < 19) return Math.max(0.01, s);
  const safeS = Math.max(0.01, s);
  return Math.max(
    0.01,
    safeS * Math.exp(weights[17] * (rating - 3 + weights[18]))
  );
}

/**
 * Optimal next interval in days for a target desiredRetention in [0.70, 0.97].
 */
export function nextIntervalFromStability(
  stability: number,
  desiredRetention: number = 0.9,
  maxIntervalDays: number = 36500
): number {
  const retention = clamp(desiredRetention, 0.7, 0.97);
  const safeS = Math.max(0.01, stability);
  const raw = (safeS / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
  return clamp(Math.round(raw), 1, Math.max(1, maxIntervalDays));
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
 * Full FSRS-4.5/5 scheduler with configurable desiredRetention (0.70-0.97),
 * learning & relearning steps, short-term stability, and leech detection.
 */
export function reviewCardFSRS(
  card: Card,
  rating: ReviewRating,
  config: DeckConfig = DEFAULT_DECK_CONFIG,
  now: number = Date.now()
): ReviewOutcome {
  const w = getWeights(config);
  const desiredRetention = clamp(config.desiredRetention ?? 0.9, 0.7, 0.97);
  const maxIvl = Math.max(1, config.maxIntervalDays);
  const minIvl = Math.max(1, config.minIntervalDays);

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
  let nextStability = prevStability;
  let nextDifficultyVal = prevDifficulty;
  let nextIntervalDays = card.intervalDays;
  let nextDueAt = now;
  let nextLapses = card.lapses;
  let nextIsLeech = card.isLeech;
  let wasLeech = false;
  let intervalLabel = '';

  if (card.state === 'new') {
    nextStability = initialStability(rating, w);
    nextDifficultyVal = initialDifficulty(rating, w);

    const steps =
      config.learningSteps && config.learningSteps.length > 0
        ? config.learningSteps
        : [1, 10];

    if (rating === 1) {
      nextState = 'learning';
      nextStepIndex = 0;
      const mins = steps[0];
      nextDueAt = now + mins * MS_PER_MINUTE;
      nextIntervalDays = round4(mins / 1440);
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 2) {
      nextState = 'learning';
      nextStepIndex = 0;
      const mins = getLearningHardMinutes(steps, 0);
      nextDueAt = now + mins * MS_PER_MINUTE;
      nextIntervalDays = round4(mins / 1440);
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 3) {
      if (steps.length > 1) {
        nextState = 'learning';
        nextStepIndex = 1;
        const mins = steps[1];
        nextDueAt = now + mins * MS_PER_MINUTE;
        nextIntervalDays = round4(mins / 1440);
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        const ivl = clamp(
          nextIntervalFromStability(nextStability, desiredRetention, maxIvl),
          minIvl,
          maxIvl
        );
        nextIntervalDays = ivl;
        nextDueAt = now + ivl * MS_PER_DAY;
        intervalLabel = formatInterval(ivl);
      }
    } else {
      // Easy: graduate immediately using FSRS S0(4)
      nextState = 'review';
      nextStepIndex = 0;
      const ivl = clamp(
        nextIntervalFromStability(nextStability, desiredRetention, maxIvl),
        minIvl,
        maxIvl
      );
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    }
  } else if (card.state === 'learning' || card.state === 'relearning') {
    const isRelearning = card.state === 'relearning';
    const steps = isRelearning
      ? config.relearningSteps && config.relearningSteps.length > 0
        ? config.relearningSteps
        : [10]
      : config.learningSteps && config.learningSteps.length > 0
        ? config.learningSteps
        : [1, 10];
    const currentStep = Math.min(card.stepIndex, steps.length - 1);

    const baseS = Math.max(0.01, prevStability || initialStability(rating, w));
    const baseD = prevDifficulty > 0 ? prevDifficulty : initialDifficulty(rating, w);
    nextStability = shortTermStability(baseS, rating, w);
    nextDifficultyVal = nextDifficulty(baseD, rating, w);

    if (rating === 1) {
      nextState = isRelearning ? 'relearning' : 'learning';
      nextStepIndex = 0;
      const mins = steps[0];
      nextDueAt = now + mins * MS_PER_MINUTE;
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 2) {
      nextState = isRelearning ? 'relearning' : 'learning';
      nextStepIndex = currentStep;
      const mins = getLearningHardMinutes(steps, currentStep);
      nextDueAt = now + mins * MS_PER_MINUTE;
      intervalLabel = formatIntervalFromMinutes(mins);
    } else if (rating === 3) {
      const targetStep = currentStep + 1;
      if (targetStep < steps.length) {
        nextState = isRelearning ? 'relearning' : 'learning';
        nextStepIndex = targetStep;
        const mins = steps[targetStep];
        nextDueAt = now + mins * MS_PER_MINUTE;
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        const ivl = clamp(
          nextIntervalFromStability(nextStability, desiredRetention, maxIvl),
          minIvl,
          maxIvl
        );
        nextIntervalDays = ivl;
        nextDueAt = now + ivl * MS_PER_DAY;
        intervalLabel = formatInterval(ivl);
      }
    } else {
      nextState = 'review';
      nextStepIndex = 0;
      // Ensure Easy gives a longer stability/interval than Good
      const goodS = shortTermStability(baseS, 3, w);
      const goodIvl = nextIntervalFromStability(goodS, desiredRetention, maxIvl);
      let easyIvl = nextIntervalFromStability(nextStability, desiredRetention, maxIvl);
      if (easyIvl <= goodIvl) {
        easyIvl = Math.min(maxIvl, goodIvl + 1);
      }
      const ivl = clamp(easyIvl, minIvl, maxIvl);
      nextIntervalDays = ivl;
      nextDueAt = now + ivl * MS_PER_DAY;
      intervalLabel = formatInterval(ivl);
    }
  } else {
    // Review state
    const baseS = Math.max(0.01, prevStability > 0 ? prevStability : Math.max(1, prevInterval));
    const baseD = prevDifficulty > 0 ? clamp(prevDifficulty, 1, 10) : initialDifficulty(3, w);
    const retrievability = computeRetrievability(elapsedDays, baseS);
    nextDifficultyVal = nextDifficulty(baseD, rating, w);

    if (rating === 1) {
      nextLapses += 1;
      nextStability = nextForgetStability(baseD, baseS, retrievability, w);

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
        nextIntervalDays = nextIntervalFromStability(nextStability, desiredRetention, maxIvl);
        intervalLabel = formatIntervalFromMinutes(mins);
      } else {
        nextState = 'review';
        nextStepIndex = 0;
        const ivl = clamp(
          nextIntervalFromStability(nextStability, desiredRetention, maxIvl),
          minIvl,
          maxIvl
        );
        nextIntervalDays = ivl;
        nextDueAt = now + ivl * MS_PER_DAY;
        intervalLabel = formatInterval(ivl);
      }
    } else {
      const hardS = nextRecallStability(baseD, baseS, retrievability, 2, w);
      const goodS = nextRecallStability(baseD, baseS, retrievability, 3, w);
      const easyS = nextRecallStability(baseD, baseS, retrievability, 4, w);

      let hardIvl = nextIntervalFromStability(hardS, desiredRetention, maxIvl);
      let goodIvl = nextIntervalFromStability(goodS, desiredRetention, maxIvl);
      let easyIvl = nextIntervalFromStability(easyS, desiredRetention, maxIvl);

      // Enforce Anki monotonicity: Hard <= Good < Easy
      hardIvl = Math.min(hardIvl, goodIvl);
      goodIvl = Math.max(goodIvl, hardIvl + (rating === 3 ? 0 : 0));
      if (easyIvl <= goodIvl) {
        easyIvl = Math.min(maxIvl, goodIvl + 1);
      }

      if (rating === 2) {
        nextStability = hardS;
        nextIntervalDays = clamp(hardIvl, minIvl, maxIvl);
      } else if (rating === 3) {
        nextStability = goodS;
        nextIntervalDays = clamp(Math.max(goodIvl, hardIvl), minIvl, maxIvl);
      } else {
        nextStability = easyS;
        nextIntervalDays = clamp(easyIvl, minIvl, maxIvl);
      }

      nextState = 'review';
      nextStepIndex = 0;
      nextDueAt = now + nextIntervalDays * MS_PER_DAY;
      intervalLabel = formatInterval(nextIntervalDays);
    }
  }

  nextStability = round4(nextStability);
  nextDifficultyVal = round4(nextDifficultyVal);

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
    stability: nextStability,
    difficulty: nextDifficultyVal,
    scheduledDays: nextState === 'review' ? nextIntervalDays : 0,
    elapsedDays: round4(elapsedDays),
    updatedAt: now,
  };

  const log: ReviewLog = {
    id: generateLogId(card.id, now),
    cardId: card.id,
    deckId: card.deckId,
    rating,
    algorithm: 'fsrs',
    stateBefore: prevState,
    stateAfter: nextState,
    intervalBeforeDays: prevInterval,
    intervalAfterDays: nextIntervalDays,
    easeBefore: prevEase,
    easeAfter: prevEase,
    stabilityBefore: prevStability,
    stabilityAfter: nextStability,
    difficultyBefore: prevDifficulty,
    difficultyAfter: nextDifficultyVal,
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

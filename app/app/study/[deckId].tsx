import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Ionicons } from '@expo/vector-icons';
import {
  Card,
  Deck,
  previewIntervals,
  reviewCard,
  ReviewRating,
  stopSpeech,
  StudyQueueStats,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { FlashcardView } from '../../src/ui/components/FlashcardView';
import { radius, spacing, typography } from '../../src/ui/theme';

export default function StudyScreen() {
  const { deckId } = useLocalSearchParams<{ deckId: string }>();
  const router = useRouter();
  const { repo, theme, settings, bumpDataVersion, refreshWordStatuses } =
    useApp();

  const [deck, setDeck] = useState<Deck | null>(null);
  const [queue, setQueue] = useState<Card[]>([]);
  const [stats, setStats] = useState<StudyQueueStats>({
    newRemaining: 0,
    learningDue: 0,
    reviewRemaining: 0,
    totalDue: 0,
    newStudiedToday: 0,
    reviewsDoneToday: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionLapses, setSessionLapses] = useState(0);
  const [leechNotice, setLeechNotice] = useState<string | null>(null);

  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const dirtyRef = useRef(false);
  const lastHandledCardRef = useRef<Card | null>(null);
  const bumpDataVersionRef = useRef(bumpDataVersion);
  bumpDataVersionRef.current = bumpDataVersion;
  const refreshWordStatusesRef = useRef(refreshWordStatuses);
  refreshWordStatusesRef.current = refreshWordStatuses;

  const loadQueue = useCallback(async () => {
    if (!repo || !deckId) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const [d, res] = await Promise.all([
        repo.getDeckById(String(deckId)),
        repo.getStudyQueue(String(deckId)),
      ]);
      setDeck(d);
      setQueue(res.cards);
      setStats(res.stats);
      setRevealed(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [repo, deckId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    return () => {
      void stopSpeech();
      if (dirtyRef.current) {
        dirtyRef.current = false;
        void writeChainRef.current.then(() => {
          bumpDataVersionRef.current();
          void refreshWordStatusesRef.current();
        });
      }
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!deckId) return;
      if (dirtyRef.current) {
        dirtyRef.current = false;
        void writeChainRef.current.then(() => {
          bumpDataVersionRef.current();
          void refreshWordStatusesRef.current();
          return loadQueue();
        });
      } else {
        void loadQueue();
      }
    }, [deckId, loadQueue])
  );

  const currentCard = queue[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard || !deck) return null;
    return previewIntervals(currentCard, deck.config, Date.now());
  }, [currentCard, deck]);

  const handleRate = (rating: ReviewRating) => {
    if (!repo || !currentCard || !deck) return;
    if (lastHandledCardRef.current === currentCard) return;
    lastHandledCardRef.current = currentCard;

    const now = Date.now();
    const ratedCard = currentCard;
    const outcome = reviewCard(ratedCard, rating, deck.config, now);

    setLeechNotice(
      outcome.wasLeech
        ? `Thẻ "${ratedCard.frontWord}" vừa bị đánh dấu khó nhớ (Leech).`
        : null
    );
    setSessionReviewed((c) => c + 1);
    if (rating === 1) setSessionLapses((c) => c + 1);

    const remaining = queue.slice(1);
    const shouldRequeueNow =
      rating === 1 &&
      (outcome.card.state === 'learning' ||
        outcome.card.state === 'relearning');
    const nextQueue = shouldRequeueNow
      ? [...remaining, outcome.card]
      : remaining;

    setQueue(nextQueue);
    setStats((prev) => {
      let newRemaining = prev.newRemaining;
      let learningDue = prev.learningDue;
      let reviewRemaining = prev.reviewRemaining;
      let newStudiedToday = prev.newStudiedToday;

      if (ratedCard.state === 'new') {
        newRemaining = Math.max(0, newRemaining - 1);
        newStudiedToday += 1;
      } else if (
        ratedCard.state === 'learning' ||
        ratedCard.state === 'relearning'
      ) {
        learningDue = Math.max(0, learningDue - 1);
      } else if (ratedCard.state === 'review') {
        reviewRemaining = Math.max(0, reviewRemaining - 1);
      }

      if (shouldRequeueNow) {
        learningDue += 1;
      }

      return {
        newRemaining,
        learningDue,
        reviewRemaining,
        totalDue: newRemaining + learningDue + reviewRemaining,
        newStudiedToday,
        reviewsDoneToday: prev.reviewsDoneToday + 1,
      };
    });
    setRevealed(false);

    dirtyRef.current = true;
    const cardId = ratedCard.id;
    const isSessionDone = nextQueue.length === 0;
    writeChainRef.current = writeChainRef.current
      .then(async () => {
        await repo.submitReview(cardId, rating, now);
      })
      .catch(() => {
        // Keep the serialized write chain alive if a background write fails
      })
      .then(() => {
        if (isSessionDone && dirtyRef.current) {
          dirtyRef.current = false;
          bumpDataVersionRef.current();
          void refreshWordStatusesRef.current();
        }
      });
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Ôn tập Flashcards' }} />
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Ôn tập Flashcards' }} />
        <EmptyState
          theme={theme}
          icon="alert-circle-outline"
          title="Không thể mở bộ thẻ"
          subtitle={loadError}
          actionLabel="Thử lại"
          onAction={() => void loadQueue()}
        />
      </View>
    );
  }

  if (!deck) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Ôn tập Flashcards' }} />
        <EmptyState
          theme={theme}
          icon="layers-outline"
          title="Không tìm thấy bộ thẻ"
          actionLabel="Quay lại"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <JsStack.Screen
        options={{
          title: deck.name,
          headerRight: () => (
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: '/deck-settings/[deckId]',
                  params: { deckId: deck.id },
                })
              }
              hitSlop={8}
              style={{ marginRight: 4 }}
            >
              <Ionicons
                name="options-outline"
                size={22}
                color={theme.text}
              />
            </TouchableOpacity>
          ),
        }}
      />

      {leechNotice ? (
        <View style={[styles.leechBanner, { backgroundColor: theme.dangerBg }]}>
          <Ionicons name="warning-outline" size={17} color={theme.danger} />
          <Text style={[styles.leechText, { color: theme.danger }]}>
            {leechNotice}
          </Text>
        </View>
      ) : null}

      {currentCard && previews ? (
        <FlashcardView
          card={currentCard}
          stats={stats}
          previews={previews}
          revealed={revealed}
          showHintDefault={false}
          ttsRate={settings.defaultTtsRate}
          autoPlayFrontAudio={Boolean(deck.config.autoPlayFrontAudio)}
          autoPlayBackAudio={Boolean(deck.config.autoPlayBackAudio)}
          swipeConfig={settings.studySwipeConfig}
          tapConfig={settings.studyTapConfig}
          theme={theme}
          onReveal={() => setRevealed(true)}
          onRate={handleRate}
        />
      ) : (
        <View style={styles.completeWrap}>
          <View
            style={[
              styles.completeCard,
              {
                backgroundColor: theme.card,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.checkCircle,
                { backgroundColor: theme.successBg },
              ]}
            >
              <Ionicons name="checkmark" size={38} color={theme.success} />
            </View>
            <Text style={[styles.completeTitle, { color: theme.text }]}>
              Hoàn thành phiên ôn tập!
            </Text>
            <Text
              style={[styles.completeSub, { color: theme.textSecondary }]}
            >
              Bạn đã học hết các thẻ đến hạn hôm nay trong bộ "{deck.name}".
            </Text>

            <View style={styles.summaryRow}>
              <View
                style={[
                  styles.summaryBox,
                  { backgroundColor: theme.surfaceAlt },
                ]}
              >
                <Text style={[styles.summaryNum, { color: theme.primary }]}>
                  {sessionReviewed}
                </Text>
                <Text style={[styles.summaryLbl, { color: theme.textMuted }]}>
                  Lượt ôn phiên này
                </Text>
              </View>
              <View
                style={[
                  styles.summaryBox,
                  { backgroundColor: theme.surfaceAlt },
                ]}
              >
                <Text
                  style={[styles.summaryNum, { color: theme.ankiLearning }]}
                >
                  {sessionLapses}
                </Text>
                <Text style={[styles.summaryLbl, { color: theme.textMuted }]}>
                  Bấm "Lại"
                </Text>
              </View>
            </View>

            <View style={styles.completeActions}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => router.back()}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.primary },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.primaryText },
                  ]}
                >
                  Quay lại danh sách bộ thẻ
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() =>
                  router.push({
                    pathname: '/deck-settings/[deckId]',
                    params: { deckId: deck.id },
                  })
                }
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: theme.surfaceAlt,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[styles.secondaryBtnText, { color: theme.text }]}
                >
                  Cài đặt bộ thẻ / Thuật toán
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leechBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  leechText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  completeWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  completeCard: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xxl,
    alignItems: 'center',
    gap: spacing.md,
  },
  checkCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  completeTitle: {
    ...typography.screenTitle,
    fontSize: 21,
    textAlign: 'center',
  },
  completeSub: {
    ...typography.body,
    textAlign: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: spacing.md,
    width: '100%',
    marginTop: spacing.xs,
  },
  summaryBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  summaryNum: {
    fontSize: 24,
    fontWeight: '700',
  },
  summaryLbl: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  completeActions: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  primaryBtn: {
    paddingVertical: spacing.md + 1,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

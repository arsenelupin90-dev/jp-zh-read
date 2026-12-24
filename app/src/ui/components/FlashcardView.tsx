import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  Card,
  IntervalPreview,
  ReviewRating,
  StudyQueueStats,
  StudySwipeAction,
  StudySwipeConfig,
} from '../../core';
import { speakWord } from '../../core';
import {
  getLevelBadgeColors,
  getScriptLabel,
  radius,
  spacing,
  ThemeColors,
  typography,
} from '../theme';
import { Badge } from './Badge';

const SWIPE_ACTION_SHORT_LABELS: Record<StudySwipeAction, string> = {
  none: '',
  reveal: 'Lật',
  again: 'Lại',
  hard: 'Khó',
  good: 'Tốt',
  easy: 'Dễ',
  speak: 'Đọc',
};

function buildSwipeHint(cfg: StudySwipeConfig | undefined, revealed: boolean): string {
  if (!cfg || !cfg.enabled) return '';
  const entries: Array<[string, StudySwipeAction]> = revealed
    ? [
        ['←', cfg.backLeft],
        ['→', cfg.backRight],
        ['↑', cfg.backUp],
        ['↓', cfg.backDown],
      ]
    : [
        ['←', cfg.frontLeft],
        ['→', cfg.frontRight],
        ['↑', cfg.frontUp],
        ['↓', cfg.frontDown],
      ];
  const parts = entries
    .filter(([, act]) => act !== 'none')
    .map(([arrow, act]) => `${arrow} ${SWIPE_ACTION_SHORT_LABELS[act]}`);
  return parts.length > 0 ? `Vuốt: ${parts.join(' · ')}` : '';
}

interface FlashcardViewProps {
  card: Card;
  stats: StudyQueueStats;
  previews: IntervalPreview;
  revealed: boolean;
  showHintDefault: boolean;
  ttsRate: number;
  autoPlayFrontAudio?: boolean;
  autoPlayBackAudio?: boolean;
  swipeConfig?: StudySwipeConfig;
  theme: ThemeColors;
  onReveal: () => void;
  onRate: (rating: ReviewRating) => void;
}

export function FlashcardView({
  card,
  stats,
  previews,
  revealed,
  showHintDefault,
  ttsRate,
  autoPlayFrontAudio = false,
  autoPlayBackAudio = false,
  swipeConfig,
  theme,
  onReveal,
  onRate,
}: FlashcardViewProps) {
  const [showReadingHint, setShowReadingHint] = useState(showHintDefault);

  // Scroll tracking for full-container PanResponder 4-way swipe gestures
  const scrollOffsetRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const gestureHandledRef = useRef(false);

  // Auto-play front audio once when card appears
  useEffect(() => {
    if (autoPlayFrontAudio && !revealed) {
      void speakWord(card.frontWord, card.script, ttsRate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  // Auto-play back audio when flipping to answer
  const prevRevealedRef = useRef(revealed);
  useEffect(() => {
    if (!prevRevealedRef.current && revealed && autoPlayBackAudio) {
      const text = card.exampleSentence || card.frontWord;
      void speakWord(text, card.script, ttsRate);
    }
    prevRevealedRef.current = revealed;
  }, [card.id, revealed, autoPlayBackAudio, card.exampleSentence, card.frontWord, card.script, ttsRate]);

  const totalRemaining =
    stats.newRemaining + stats.learningDue + stats.reviewRemaining;
  const completedToday = stats.reviewsDoneToday;
  const totalForBar = Math.max(1, totalRemaining + completedToday);
  const progressPct = Math.min(100, Math.round((completedToday / totalForBar) * 100));

  const levelColors = getLevelBadgeColors(theme, card.level);
  const scriptColors = theme.scripts[card.script] ?? theme.scripts.ja;

  const showFormsDiff =
    card.language === 'zh' &&
    Boolean(card.simplified || card.traditional) &&
    card.simplified !== card.traditional;

  const ratingButtons: Array<{
    rating: ReviewRating;
    label: string;
    bg: string;
    fg: string;
    border: string;
  }> = [
    {
      rating: 1,
      label: 'Lại',
      bg: theme.ankiLearningBg,
      fg: theme.ankiLearning,
      border: theme.ankiLearning + '55',
    },
    {
      rating: 2,
      label: 'Khó',
      bg: theme.ankiHardBg,
      fg: theme.ankiHard,
      border: theme.ankiHard + '55',
    },
    {
      rating: 3,
      label: 'Tốt',
      bg: theme.ankiReviewBg,
      fg: theme.ankiReview,
      border: theme.ankiReview + '55',
    },
    {
      rating: 4,
      label: 'Dễ',
      bg: theme.ankiEasyBg,
      fg: theme.ankiEasy,
      border: theme.ankiEasy + '55',
    },
  ];

  const handlePlayWord = () => {
    void speakWord(card.frontWord, card.script, ttsRate);
  };

  const handlePlaySentence = () => {
    if (card.exampleSentence) {
      void speakWord(card.exampleSentence, card.script, ttsRate);
    }
  };

  const executeSwipeAction = (action: StudySwipeAction) => {
    switch (action) {
      case 'reveal':
        if (!revealed) onReveal();
        break;
      case 'again':
        if (revealed) onRate(1);
        break;
      case 'hard':
        if (revealed) onRate(2);
        break;
      case 'good':
        if (revealed) onRate(3);
        break;
      case 'easy':
        if (revealed) onRate(4);
        break;
      case 'speak':
        handlePlayWord();
        break;
      case 'none':
      default:
        break;
    }
  };

  const latestRef = useRef({
    swipeConfig,
    revealed,
    executeSwipeAction,
  });
  latestRef.current = {
    swipeConfig,
    revealed,
    executeSwipeAction,
  };

  const finishGesture = useRef((dx: number, dy: number) => {
    if (gestureHandledRef.current) return;
    gestureHandledRef.current = true;

    const cur = latestRef.current;
    if (!cur.swipeConfig?.enabled) return;

    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (absDx >= 38 && absDx > absDy) {
      const action =
        dx < 0
          ? cur.revealed
            ? cur.swipeConfig.backLeft
            : cur.swipeConfig.frontLeft
          : cur.revealed
            ? cur.swipeConfig.backRight
            : cur.swipeConfig.frontRight;
      cur.executeSwipeAction(action);
      return;
    }

    if (absDy >= 42 && absDy > absDx) {
      const action =
        dy > 0
          ? cur.revealed
            ? cur.swipeConfig.backDown
            : cur.swipeConfig.frontDown
          : cur.revealed
            ? cur.swipeConfig.backUp
            : cur.swipeConfig.frontUp;
      cur.executeSwipeAction(action);
    }
  }).current;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, g) => {
        const cur = latestRef.current;
        if (!cur.swipeConfig?.enabled) return false;
        const absDx = Math.abs(g.dx);
        const absDy = Math.abs(g.dy);

        // Always capture horizontal swipes anywhere on the study screen
        if (absDx > 14 && absDx > absDy * 1.15) return true;

        const overflows =
          contentHeightRef.current > viewportHeightRef.current + 12;
        if (!overflows) {
          return absDy > 14 && absDy > absDx * 1.15;
        }
        if (
          g.dy > 14 &&
          absDy > absDx * 1.15 &&
          scrollOffsetRef.current <= 16
        ) {
          return true;
        }
        const canScrollDown =
          scrollOffsetRef.current <
          contentHeightRef.current - viewportHeightRef.current - 12;
        if (g.dy < -14 && absDy > absDx * 1.15 && !canScrollDown) {
          return true;
        }
        return false;
      },
      onPanResponderGrant: () => {
        gestureHandledRef.current = false;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_, g) => {
        finishGesture(g.dx, g.dy);
      },
      onPanResponderTerminate: (_, g) => {
        finishGesture(g.dx, g.dy);
      },
    })
  ).current;

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
  };

  const handleScrollLayout = (e: LayoutChangeEvent) => {
    viewportHeightRef.current = e.nativeEvent.layout.height;
  };

  const handleContentSizeChange = (_w: number, h: number) => {
    contentHeightRef.current = h;
  };

  const swipeHintText = buildSwipeHint(swipeConfig, revealed);

  return (
    <View {...panResponder.panHandlers} style={styles.root}>
      {/* Progress & Anki queue counters */}
      <View style={styles.statsHeader}>
        <View style={styles.counterGroup}>
          <View style={[styles.counterPill, { backgroundColor: theme.ankiNewBg }]}>
            <Text style={[styles.counterText, { color: theme.ankiNew }]}>
              Mới: {stats.newRemaining}
            </Text>
          </View>
          <View
            style={[styles.counterPill, { backgroundColor: theme.ankiLearningBg }]}
          >
            <Text style={[styles.counterText, { color: theme.ankiLearning }]}>
              Học: {stats.learningDue}
            </Text>
          </View>
          <View
            style={[styles.counterPill, { backgroundColor: theme.ankiReviewBg }]}
          >
            <Text style={[styles.counterText, { color: theme.ankiReview }]}>
              Ôn: {stats.reviewRemaining}
            </Text>
          </View>
        </View>
        <View
          style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}
        >
          <View
            style={[
              styles.progressFill,
              { width: `${progressPct}%`, backgroundColor: theme.primary },
            ]}
          />
        </View>
      </View>

      {/* Card Body */}
      <ScrollView
        style={styles.cardScroll}
        contentContainerStyle={styles.cardScrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onLayout={handleScrollLayout}
        onContentSizeChange={handleContentSizeChange}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.card,
              borderColor: theme.border,
            },
          ]}
        >
          {/* Meta Badges */}
          <View style={styles.badgeRow}>
            <Badge
              label={getScriptLabel(card.script)}
              bg={scriptColors.bg}
              fg={scriptColors.fg}
              border={scriptColors.border}
            />
            {card.level ? (
              <Badge
                label={String(card.level)}
                bg={levelColors.bg}
                fg={levelColors.fg}
                border={levelColors.border}
              />
            ) : null}
            {card.isLeech ? (
              <Badge
                label="Khó nhớ"
                bg={theme.dangerBg}
                fg={theme.danger}
                border={theme.danger + '44'}
              />
            ) : null}
          </View>

          {/* Front Word */}
          <View style={styles.frontHero}>
            {(revealed || showReadingHint) && card.reading ? (
              <Text
                style={[styles.readingTop, { color: theme.textSecondary }]}
              >
                {card.reading}
              </Text>
            ) : null}

            <Text style={[styles.frontWord, { color: theme.text }]}>
              {card.frontWord}
            </Text>

            <View style={styles.frontActions}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={handlePlayWord}
                style={[
                  styles.audioBtn,
                  { backgroundColor: theme.primaryMuted },
                ]}
              >
                <Ionicons name="volume-high" size={18} color={theme.primary} />
                <Text style={[styles.audioBtnText, { color: theme.primary }]}>
                  Nghe
                </Text>
              </TouchableOpacity>

              {!revealed && card.reading ? (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setShowReadingHint((v) => !v)}
                  style={[
                    styles.hintBtn,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons
                    name={showReadingHint ? 'eye-off-outline' : 'eye-outline'}
                    size={16}
                    color={theme.textSecondary}
                  />
                  <Text
                    style={[styles.hintBtnText, { color: theme.textSecondary }]}
                  >
                    {showReadingHint
                      ? 'Ẩn phiên âm'
                      : card.language === 'ja'
                      ? 'Gợi ý Furigana'
                      : 'Gợi ý Pinyin'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Back Answer */}
          {revealed ? (
            <View
              style={[
                styles.backSection,
                { borderTopColor: theme.divider },
              ]}
            >
              {/* Han-Viet & Alternate Script */}
              {card.hanViet || showFormsDiff ? (
                <View style={styles.metaInfoRow}>
                  {card.hanViet ? (
                    <View
                      style={[
                        styles.metaPill,
                        { backgroundColor: theme.primaryMuted },
                      ]}
                    >
                      <Text
                        style={[
                          styles.metaPillLabel,
                          { color: theme.hanVietText },
                        ]}
                      >
                        Hán-Việt: {card.hanViet}
                      </Text>
                    </View>
                  ) : null}
                  {showFormsDiff ? (
                    <View
                      style={[
                        styles.metaPill,
                        { backgroundColor: theme.surfaceAlt },
                      ]}
                    >
                      <Text
                        style={[
                          styles.metaPillLabel,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {card.simplified} / {card.traditional}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Meanings */}
              <View style={styles.meaningBlock}>
                <Text style={[styles.blockLabel, { color: theme.textMuted }]}>
                  NGHĨA TIẾNG VIỆT
                </Text>
                {card.meaningsVi.length > 0 ? (
                  <Text style={[styles.meaningViText, { color: theme.text }]}>
                    {card.meaningsVi.join(' · ')}
                  </Text>
                ) : (
                  <Text style={[styles.mutedText, { color: theme.textMuted }]}>
                    (Chưa có nghĩa tiếng Việt)
                  </Text>
                )}

                {card.meaningsEn.length > 0 ? (
                  <>
                    <Text
                      style={[
                        styles.blockLabel,
                        { color: theme.textMuted, marginTop: spacing.md },
                      ]}
                    >
                      ENGLISH
                    </Text>
                    <Text
                      style={[
                        styles.meaningEnText,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {card.meaningsEn.join('; ')}
                    </Text>
                  </>
                ) : null}
              </View>

              {/* Example sentence + Vietnamese + source newspaper */}
              {card.exampleSentence ? (
                <View
                  style={[
                    styles.exampleCard,
                    {
                      backgroundColor: theme.readerBackground,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <View style={styles.exampleHeader}>
                    <Text
                      style={[styles.blockLabel, { color: theme.textMuted }]}
                    >
                      CÂU VÍ DỤ TỪ BÁO
                    </Text>
                    <TouchableOpacity
                      onPress={handlePlaySentence}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons
                        name="volume-medium-outline"
                        size={18}
                        color={theme.primary}
                      />
                    </TouchableOpacity>
                  </View>
                  <Text style={[styles.exampleText, { color: theme.text }]}>
                    {card.exampleSentence}
                  </Text>
                  {card.exampleTranslationVi ? (
                    <Text
                      style={[
                        styles.exampleViText,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {card.exampleTranslationVi}
                    </Text>
                  ) : null}
                  {card.sourceArticleTitle ? (
                    <Text
                      numberOfLines={1}
                      style={[styles.sourceText, { color: theme.textMuted }]}
                    >
                      Nguồn: {card.sourceArticleTitle}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Bottom Action Area */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.surface,
            borderTopColor: theme.borderSubtle,
          },
        ]}
      >
        {swipeHintText ? (
          <Text
            numberOfLines={1}
            style={[styles.swipeHintText, { color: theme.textMuted }]}
          >
            {swipeHintText}
          </Text>
        ) : null}
        {!revealed ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onReveal}
            style={[styles.revealBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.revealBtnText, { color: theme.primaryText }]}>
              Hiện đáp án
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.ratingRow}>
            {ratingButtons.map((btn) => {
              const preview = previews[btn.rating];
              return (
                <TouchableOpacity
                  key={btn.rating}
                  activeOpacity={0.8}
                  onPress={() => onRate(btn.rating)}
                  style={[
                    styles.ratingBtn,
                    {
                      backgroundColor: btn.bg,
                      borderColor: btn.border,
                    },
                  ]}
                >
                  <Text style={[styles.ratingLabel, { color: btn.fg }]}>
                    {btn.label}
                  </Text>
                  <Text style={[styles.ratingInterval, { color: btn.fg }]}>
                    {preview.intervalLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  statsHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  counterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  counterPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  counterText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  cardScroll: {
    flex: 1,
  },
  cardScrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    flexGrow: 1,
  },
  card: {
    flex: 1,
    minHeight: 340,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xl,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  frontHero: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
  },
  readingTop: {
    ...typography.flashcardReading,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  frontWord: {
    ...typography.flashcardWord,
    textAlign: 'center',
  },
  frontActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  audioBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  audioBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  hintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hintBtnText: {
    fontSize: 13,
    fontWeight: '500',
  },
  backSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  metaInfoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metaPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  metaPillLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  meaningBlock: {
    gap: 2,
  },
  blockLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  meaningViText: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '600',
  },
  meaningEnText: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  mutedText: {
    fontSize: 14,
    fontStyle: 'italic',
  },
  exampleCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: 5,
  },
  exampleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  exampleText: {
    fontSize: 16.5,
    lineHeight: 25,
  },
  exampleViText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  sourceText: {
    fontSize: 11.5,
    marginTop: 2,
    fontStyle: 'italic',
  },
  bottomBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: 6,
  },
  swipeHintText: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  revealBtn: {
    paddingVertical: spacing.md + 2,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  revealBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  ratingRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  ratingBtn: {
    flex: 1,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  ratingLabel: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  ratingInterval: {
    fontSize: 11.5,
    fontWeight: '600',
    opacity: 0.9,
  },
});

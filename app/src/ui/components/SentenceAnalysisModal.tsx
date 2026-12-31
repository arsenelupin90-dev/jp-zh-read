import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  GestureResponderEvent,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  Language,
  ScriptType,
  SentenceAnalysis,
  speakWord,
} from '../../core';
import {
  createFullScreenSwipeController,
  SwipeControllerConfig,
} from '../gestures/swipeGesture';
import {
  getLevelBadgeColors,
  radius,
  spacing,
  ThemeColors,
} from '../theme';
import { Badge } from './Badge';

export interface SentenceAnalysisTarget {
  sentenceNumber: number;
  sentenceText: string;
  sentenceKey: string;
  language: Language;
  script: ScriptType;
  existingTranslationVi?: string;
}

interface SentenceAnalysisModalProps {
  visible: boolean;
  target: SentenceAnalysisTarget | null;
  analysis: SentenceAnalysis | null;
  theme: ThemeColors;
  ttsRate: number;
  hasGeminiKey: boolean;
  aiLoading: boolean;
  aiError: string | null;
  canPrevSentence?: boolean;
  canNextSentence?: boolean;
  onPrevSentence?: () => void;
  onNextSentence?: () => void;
  onClose: () => void;
  onRunAiAnalysis: () => void;
  onOpenSettings: () => void;
}

export const SentenceAnalysisModal = React.memo(function SentenceAnalysisModal({
  visible,
  target,
  analysis,
  theme,
  ttsRate,
  hasGeminiKey,
  aiLoading,
  aiError,
  canPrevSentence,
  canNextSentence,
  onPrevSentence,
  onNextSentence,
  onClose,
  onRunAiAnalysis,
  onOpenSettings,
}: SentenceAnalysisModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [speaking, setSpeaking] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef(0);
  const touchStartScrollYRef = useRef(0);
  const pullStartYRef = useRef<number | null>(null);
  const lastDragDirRef = useRef<'up' | 'down' | null>(null);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const chromeTouchRef = useRef(false);
  const backdropTouchRef = useRef(false);

  const updateOverflowState = () => {
    const next = contentHeightRef.current > viewportHeightRef.current + 12;
    setOverflows((prev) => (prev === next ? prev : next));
  };

  useEffect(() => {
    if (!visible) {
      setSpeaking(false);
      setOverflows(false);
      scrollOffsetRef.current = 0;
      touchStartScrollYRef.current = 0;
      pullStartYRef.current = null;
      lastDragDirRef.current = null;
      viewportHeightRef.current = 0;
      contentHeightRef.current = 0;
      chromeTouchRef.current = false;
      backdropTouchRef.current = false;
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  // Reset scroll to top when switching sentences via swipe or arrow buttons
  const currentSentenceKey = target?.sentenceKey ?? null;
  useEffect(() => {
    if (visible && currentSentenceKey) {
      scrollOffsetRef.current = 0;
      touchStartScrollYRef.current = 0;
      pullStartYRef.current = null;
      lastDragDirRef.current = null;
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [visible, currentSentenceKey]);

  const handleChromeTouchStart = () => {
    chromeTouchRef.current = true;
    backdropTouchRef.current = false;
  };

  const handleBackdropTouchStart = () => {
    backdropTouchRef.current = true;
    chromeTouchRef.current = false;
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
  };

  const handleScrollTouchStart = (e: GestureResponderEvent) => {
    const y = e.nativeEvent.pageY;
    pullStartYRef.current = typeof y === 'number' ? y : null;
    lastDragDirRef.current = null;
    touchStartScrollYRef.current = scrollOffsetRef.current;
  };

  const handleScrollTouchMove = (e: GestureResponderEvent) => {
    const y = e.nativeEvent.pageY;
    if (typeof y !== 'number') return;
    if (pullStartYRef.current === null) {
      pullStartYRef.current = y;
      return;
    }
    const dy = y - pullStartYRef.current;
    if (Math.abs(dy) >= 4) {
      lastDragDirRef.current = dy > 0 ? 'down' : 'up';
    }
  };

  const handleScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const startedAtTop = touchStartScrollYRef.current <= 2;
    const endedAtTop = e.nativeEvent.contentOffset.y <= 2;
    const dir = lastDragDirRef.current;
    pullStartYRef.current = null;
    lastDragDirRef.current = null;
    if (startedAtTop && endedAtTop && dir === 'down') {
      onClose();
    }
  };

  const handleScrollLayout = (e: LayoutChangeEvent) => {
    viewportHeightRef.current = e.nativeEvent.layout.height;
    updateOverflowState();
  };

  const handleContentSizeChange = (_w: number, h: number) => {
    contentHeightRef.current = h;
    updateOverflowState();
  };

  const swipeConfigRef = useRef<SwipeControllerConfig>({
    onSwipe: () => undefined,
  });
  const swipeController = useRef(
    createFullScreenSwipeController(() => swipeConfigRef.current)
  ).current;

  const handlePressAi = () => {
    if (aiLoading || swipeController.wasSwipeHandled()) return;
    if (!hasGeminiKey) {
      Alert.alert(
        'Chưa có Gemini API key',
        'Để phân tích sâu ngữ pháp & dịch sát nghĩa bằng AI, hãy thêm Gemini API key miễn phí (aistudio.google.com) trong tab Cài đặt. Kết quả AI sẽ được lưu vĩnh viễn offline trên máy.',
        [
          { text: 'Để sau', style: 'cancel' },
          {
            text: 'Mở Cài đặt',
            onPress: () => {
              onClose();
              onOpenSettings();
            },
          },
        ]
      );
      return;
    }
    onRunAiAnalysis();
  };

  const isAi = analysis?.source === 'ai';

  swipeConfigRef.current = {
    enabled: visible && Boolean(target),
    thresholds: {
      hThreshold: 26,
      downThreshold: 38,
      upThreshold: Number.POSITIVE_INFINITY,
      dominanceRatio: 1.0,
      vDominanceRatio: 1.15,
      maxCrossAxisForVertical: 85,
    },
    onTouchStart: () => {
      touchStartScrollYRef.current = scrollOffsetRef.current;
    },
    onGestureEnd: () => {
      chromeTouchRef.current = false;
      backdropTouchRef.current = false;
    },
    shouldCapture: (dx, dy) => {
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      // Horizontal: snappier and tolerates natural thumb arcs up to 45°
      if (absDx > 6 && absDx >= absDy) return true;

      // Steal responder from chrome/footer buttons on any drag so swiping across AI button never triggers onPress
      if (chromeTouchRef.current && (absDx > 6 || absDy > 6)) return true;

      const isOverflows =
        contentHeightRef.current > viewportHeightRef.current + 12;
      const startScrollY = touchStartScrollYRef.current;

      // Swipe-down: close when non-scrollable, on backdrop, or near top
      if (
        dy > 6 &&
        absDy > absDx * 1.15 &&
        (!isOverflows ||
          backdropTouchRef.current ||
          chromeTouchRef.current ||
          startScrollY <= 32)
      ) {
        return true;
      }

      // Upward drag inside ScrollView is strictly native scrolling (swipe-up AI removed)
      return false;
    },
    onSwipe: (direction) => {
      // Swipe RIGHT -> previous sentence
      if (direction === 'right') {
        if (canPrevSentence !== false) onPrevSentence?.();
        return;
      }
      // Swipe LEFT -> next sentence
      if (direction === 'left') {
        if (canNextSentence !== false) onNextSentence?.();
        return;
      }
      // Swipe DOWN -> close modal
      if (direction === 'down') {
        onClose();
      }
    },
  };

  useEffect(() => {
    swipeController.reset();
  }, [visible, currentSentenceKey, swipeController]);

  if (!visible || !target) return null;
  const readingFull = analysis?.reading_full?.trim() ?? '';
  const translationVi =
    analysis?.translation_vi?.trim() || target.existingTranslationVi?.trim() || '';
  const clauses = analysis?.clauses ?? [];
  const grammarPoints = analysis?.grammar_points ?? [];
  const vocabItems = analysis?.vocab_items ?? [];

  const handleSpeakSentence = async () => {
    setSpeaking(true);
    try {
      await speakWord(target.sentenceText, target.script, ttsRate);
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <View
      {...swipeController.panResponder.panHandlers}
      {...swipeController.touchHandlers}
      style={[styles.overlay, { backgroundColor: theme.backdrop }]}
    >
      <View
        style={styles.dismissArea}
        onTouchStart={handleBackdropTouchStart}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPressIn={handleBackdropTouchStart}
          onPress={() => {
            if (!swipeController.wasSwipeHandled()) {
              onClose();
            }
          }}
        />
      </View>
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: theme.surfaceElevated,
            borderColor: theme.border,
            maxHeight: Math.round(windowHeight * 0.82),
          },
        ]}
      >
          {/* Handle + Header (4-way swipe chrome) */}
          <View onTouchStart={handleChromeTouchStart} style={styles.headerArea}>
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
            <View style={styles.navHintRow}>
              {onPrevSentence ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={canPrevSentence === false}
                  onPress={onPrevSentence}
                  hitSlop={8}
                  style={[
                    styles.navArrowBtn,
                    {
                      backgroundColor: theme.surfaceAlt,
                      opacity: canPrevSentence === false ? 0.35 : 1,
                    },
                  ]}
                  accessibilityLabel="Câu trước"
                >
                  <Text style={[styles.navArrowText, { color: theme.text }]}>
                    ‹
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.navArrowSpacer} />
              )}

              <Text
                numberOfLines={1}
                style={[styles.swipeHint, { color: theme.textMuted }]}
              >
                Vuốt ← câu sau · → câu trước · ↓ đóng
              </Text>

              {onNextSentence ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={canNextSentence === false}
                  onPress={onNextSentence}
                  hitSlop={8}
                  style={[
                    styles.navArrowBtn,
                    {
                      backgroundColor: theme.surfaceAlt,
                      opacity: canNextSentence === false ? 0.35 : 1,
                    },
                  ]}
                  accessibilityLabel="Câu sau"
                >
                  <Text style={[styles.navArrowText, { color: theme.text }]}>
                    ›
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.navArrowSpacer} />
              )}
            </View>
            <View style={styles.headerRow}>
              <View style={styles.headerLeft}>
                <Text style={[styles.headerTitle, { color: theme.text }]}>
                  Phân tích câu
                </Text>
                <Badge
                  label={
                    target.sentenceNumber === 0
                      ? 'Tiêu đề'
                      : `Câu ${target.sentenceNumber}`
                  }
                  bg={theme.surfaceAlt}
                  fg={theme.textSecondary}
                />
                <Badge
                  label={isAi ? 'AI · Đã lưu' : 'Offline'}
                  bg={isAi ? theme.primaryMuted : theme.surfaceAlt}
                  fg={isAi ? theme.primary : theme.textMuted}
                  border={isAi ? theme.primary + '55' : theme.borderSubtle}
                />
                {isAi && vocabItems.length > 0 ? (
                  <Badge
                    label={`Đã lưu ${vocabItems.length} từ vựng offline`}
                    bg={theme.successBg}
                    fg={theme.success}
                    border={theme.success + '55'}
                  />
                ) : null}
              </View>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: theme.surfaceAlt }]}
                accessibilityLabel="Đóng phân tích câu"
              >
                <Ionicons name="close" size={20} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <View
            style={styles.scrollView}
            onTouchStart={handleScrollTouchStart}
            onTouchMove={handleScrollTouchMove}
          >
          <ScrollView
            ref={scrollViewRef}
            style={styles.scrollViewInner}
            scrollEnabled={overflows}
            overScrollMode="never"
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            scrollEventThrottle={16}
            onScroll={handleScroll}
            onScrollEndDrag={handleScrollEndDrag}
            onLayout={handleScrollLayout}
            onContentSizeChange={handleContentSizeChange}
          >
            {/* Quote Card with left accent bar */}
            <View
              style={[
                styles.quoteCard,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderLeftColor: theme.primary,
                },
              ]}
            >
              <View style={styles.quoteTopRow}>
                <Text style={[styles.sentenceOriginal, { color: theme.text }]}>
                  {target.sentenceText}
                </Text>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={handleSpeakSentence}
                  style={[
                    styles.speakBtn,
                    {
                      backgroundColor: theme.primaryMuted,
                      borderColor: theme.primary + '33',
                    },
                  ]}
                  accessibilityLabel="Nghe câu"
                >
                  <Ionicons
                    name={speaking ? 'volume-high' : 'volume-medium-outline'}
                    size={20}
                    color={theme.primary}
                  />
                </TouchableOpacity>
              </View>

              {readingFull ? (
                <Text style={[styles.readingFull, { color: theme.textSecondary }]}>
                  ({readingFull})
                </Text>
              ) : null}

              {translationVi ? (
                <Text style={[styles.translationLine, { color: theme.text }]}>
                  <Text style={styles.translationLabel}>Dịch: </Text>
                  <Text style={styles.translationItalic}>{translationVi}</Text>
                </Text>
              ) : null}
            </View>

            {/* Clauses / Components */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Vai trò từng thành phần trong câu:
              </Text>
              {clauses.length > 0 ? (
                <View style={styles.bulletList}>
                  {clauses.map((c, idx) => (
                    <View
                      key={`clause-${idx}`}
                      style={[
                        styles.clauseRow,
                        { borderColor: theme.borderSubtle },
                      ]}
                    >
                      <Text style={[styles.bulletDot, { color: theme.primary }]}>
                        •
                      </Text>
                      <View style={styles.clauseBody}>
                        <View style={styles.clauseHeader}>
                          <View
                            style={[
                              styles.pill,
                              {
                                backgroundColor: theme.primaryMuted,
                                borderColor: theme.primary + '33',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.pillText,
                                { color: theme.primary },
                              ]}
                            >
                              {c.text}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.clauseRole,
                              { color: theme.textSecondary },
                            ]}
                          >
                            {c.role}
                          </Text>
                        </View>
                        {c.meaning_vi ? (
                          <Text
                            style={[
                              styles.clauseMeaning,
                              { color: theme.textMuted },
                            ]}
                          >
                            {c.meaning_vi}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.emptyHint, { color: theme.textMuted }]}>
                  Chưa tách được thành phần câu. Hãy thử phân tích sâu bằng AI.
                </Text>
              )}
            </View>

            {/* Grammar Points */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Cấu trúc ngữ pháp cụ thể:
              </Text>
              {grammarPoints.length > 0 ? (
                <View style={styles.bulletList}>
                  {grammarPoints.map((gp, idx) => {
                    const lvlColors = gp.level
                      ? getLevelBadgeColors(theme, gp.level)
                      : null;
                    return (
                      <View
                        key={`gp-${idx}`}
                        style={[
                          styles.grammarCard,
                          {
                            backgroundColor: theme.surface,
                            borderColor: theme.borderSubtle,
                          },
                        ]}
                      >
                        <View style={styles.grammarTopRow}>
                          <View
                            style={[
                              styles.grammarPill,
                              {
                                backgroundColor: theme.infoBg,
                                borderColor: theme.info + '44',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.grammarPillText,
                                { color: theme.info },
                              ]}
                            >
                              {gp.pattern}
                            </Text>
                          </View>
                          {gp.level && lvlColors ? (
                            <Badge
                              label={gp.level}
                              bg={lvlColors.bg}
                              fg={lvlColors.fg}
                              border={lvlColors.border}
                            />
                          ) : null}
                        </View>
                        {gp.explanation ? (
                          <Text
                            style={[
                              styles.grammarExplanation,
                              { color: theme.textSecondary },
                            ]}
                          >
                            {gp.explanation}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View
                  style={[
                    styles.hintBox,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons
                    name="sparkles-outline"
                    size={16}
                    color={theme.textMuted}
                  />
                  <Text style={[styles.emptyHint, { color: theme.textMuted, flex: 1 }]}>
                    Chế độ offline chưa phát hiện mẫu ngữ pháp nổi bật. Nhấn nút
                    bên dưới để AI (Gemini) phân tích sâu và lưu vĩnh viễn.
                  </Text>
                </View>
              )}
            </View>

            {/* AI-Extracted Offline Vocabulary */}
            {vocabItems.length > 0 ? (
              <View style={styles.section}>
                <View style={styles.vocabSectionHeader}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    Từ vựng AI trích xuất ({vocabItems.length}):
                  </Text>
                  <Badge
                    label="Đã lưu offline"
                    bg={theme.successBg}
                    fg={theme.success}
                    border={theme.success + '55'}
                  />
                </View>
                <View style={styles.bulletList}>
                  {vocabItems.map((item, idx) => {
                    const lvlColors = item.level
                      ? getLevelBadgeColors(theme, item.level)
                      : null;
                    const primaryMeaning =
                      item.meanings_vi?.length
                        ? item.meanings_vi.join('; ')
                        : item.meanings_en?.join('; ') || '';
                    return (
                      <View
                        key={`vocab-${item.lemma}-${idx}`}
                        style={[
                          styles.grammarCard,
                          {
                            backgroundColor: theme.surface,
                            borderColor: theme.borderSubtle,
                          },
                        ]}
                      >
                        <View style={styles.grammarTopRow}>
                          <Text
                            style={[
                              styles.vocabLemma,
                              { color: theme.text },
                            ]}
                          >
                            {item.lemma}
                          </Text>
                          {item.reading && target.language !== 'de' ? (
                            <Text
                              style={[
                                styles.vocabReading,
                                { color: theme.textSecondary },
                              ]}
                            >
                              {item.reading}
                            </Text>
                          ) : null}
                          {item.level && lvlColors ? (
                            <Badge
                              label={item.level}
                              bg={lvlColors.bg}
                              fg={lvlColors.fg}
                              border={lvlColors.border}
                            />
                          ) : null}
                          {item.pos ? (
                            <Text
                              style={[
                                styles.vocabPos,
                                { color: theme.textMuted },
                              ]}
                            >
                              {item.pos}
                            </Text>
                          ) : null}
                        </View>
                        {target.language !== 'de' && item.han_viet ? (
                          <Text
                            style={[
                              styles.vocabHanViet,
                              { color: theme.hanVietText },
                            ]}
                          >
                            Hán-Việt: {item.han_viet}
                          </Text>
                        ) : null}
                        {primaryMeaning ? (
                          <Text
                            style={[
                              styles.grammarExplanation,
                              { color: theme.textSecondary },
                            ]}
                          >
                            {primaryMeaning}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* AI Error banner */}
            {aiError ? (
              <View
                style={[styles.errorBanner, { backgroundColor: theme.dangerBg }]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={theme.danger}
                />
                <Text style={[styles.errorText, { color: theme.danger }]}>
                  {aiError}
                </Text>
              </View>
            ) : null}
          </ScrollView>
          </View>

          {/* Footer AI CTA */}
          <View
            onTouchStart={handleChromeTouchStart}
            style={[
              styles.footer,
              {
                borderTopColor: theme.divider,
                backgroundColor: theme.surfaceElevated,
                paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs),
              },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={aiLoading}
              onPress={handlePressAi}
              style={[
                styles.aiButton,
                {
                  backgroundColor: theme.primary,
                  opacity: aiLoading ? 0.78 : 1,
                },
              ]}
            >
              {aiLoading ? (
                <ActivityIndicator size="small" color={theme.primaryText} />
              ) : (
                <Ionicons
                  name="sparkles"
                  size={18}
                  color={theme.primaryText}
                />
              )}
              <Text style={[styles.aiButtonText, { color: theme.primaryText }]}>
                {aiLoading
                  ? 'Đang phân tích bằng AI...'
                  : isAi
                    ? 'Phân tích lại bằng AI'
                    : 'Phân tích sâu bằng AI (Gemini)'}
              </Text>
            </TouchableOpacity>
            {!hasGeminiKey ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  onClose();
                  onOpenSettings();
                }}
                style={styles.keyNoticeRow}
              >
                <Ionicons
                  name="key-outline"
                  size={13}
                  color={theme.textMuted}
                />
                <Text style={[styles.keyNoticeText, { color: theme.textMuted }]}>
                  Tùy chọn: thêm Gemini API key miễn phí trong Cài đặt
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1001,
    elevation: 25,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    flexDirection: 'column',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerArea: {
    flexShrink: 0,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  scrollView: {
    flexShrink: 1,
    flexGrow: 0,
  },
  scrollViewInner: {
    flexShrink: 1,
    flexGrow: 0,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  navHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs + 2,
  },
  navArrowBtn: {
    width: 28,
    height: 24,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowText: {
    fontSize: 18,
    lineHeight: 20,
    fontWeight: '600',
  },
  navArrowSpacer: {
    width: 28,
    height: 24,
  },
  swipeHint: {
    flex: 1,
    fontSize: 10.5,
    fontWeight: '500',
    textAlign: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginRight: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  quoteCard: {
    borderLeftWidth: 4,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs + 2,
  },
  quoteTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  sentenceOriginal: {
    flex: 1,
    fontSize: 18,
    lineHeight: 27,
    fontWeight: '700',
  },
  speakBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  readingFull: {
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '500',
  },
  translationLine: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: 2,
  },
  translationLabel: {
    fontWeight: '700',
  },
  translationItalic: {
    fontStyle: 'italic',
  },
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  bulletList: {
    gap: spacing.sm,
  },
  clauseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingBottom: spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bulletDot: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  clauseBody: {
    flex: 1,
    gap: 3,
  },
  clauseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  clauseRole: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  clauseMeaning: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  grammarCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: 6,
  },
  grammarTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  grammarPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  grammarPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  grammarExplanation: {
    fontSize: 13,
    lineHeight: 19,
  },
  vocabSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  vocabLemma: {
    fontSize: 15,
    fontWeight: '700',
  },
  vocabReading: {
    fontSize: 13,
    fontWeight: '500',
  },
  vocabPos: {
    fontSize: 11.5,
    fontStyle: 'italic',
  },
  vocabHanViet: {
    fontSize: 12,
    fontWeight: '700',
  },
  hintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyHint: {
    fontSize: 12.5,
    lineHeight: 18,
    fontStyle: 'italic',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  footer: {
    flexShrink: 0,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs + 2,
  },
  aiButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  aiButtonText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  keyNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 2,
  },
  keyNoticeText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
});

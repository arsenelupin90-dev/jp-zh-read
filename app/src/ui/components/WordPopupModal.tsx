import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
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
import type {
  Deck,
  Language,
  ScriptType,
  Token,
  VocabEntry,
  WordStatus,
} from '../../core';
import { speakWord } from '../../core';
import {
  createFullScreenSwipeController,
  SwipeControllerConfig,
} from '../gestures/swipeGesture';
import {
  getLevelBadgeColors,
  radius,
  spacing,
  ThemeColors,
  typography,
} from '../theme';
import { Badge } from './Badge';

export interface WordPopupContext {
  token?: Token;
  vocabId?: string | null;
  vocab?: VocabEntry | null;
  language: Language;
  script: ScriptType;
  sentenceText?: string;
  sentenceTranslationVi?: string;
  articleId?: string | null;
  articleTitle?: string;
}

interface WordPopupModalProps {
  visible: boolean;
  context: WordPopupContext | null;
  theme: ThemeColors;
  ttsRate: number;
  showHanViet: boolean;
  wordStatus?: WordStatus;
  decks: Deck[];
  defaultDeckId?: string;
  onClose: () => void;
  onChangeStatus?: (vocabId: string, status: WordStatus) => Promise<void> | void;
  onAddToDeck: (deckId: string, ctx: WordPopupContext) => Promise<boolean>;
  hasCardInDeck?: (deckId: string, vocabId: string) => Promise<boolean>;
  canPrevWord?: boolean;
  canNextWord?: boolean;
  onPrevWord?: () => void;
  onNextWord?: () => void;
}

export const WordPopupModal = React.memo(function WordPopupModal({
  visible,
  context,
  theme,
  ttsRate,
  showHanViet,
  decks,
  defaultDeckId,
  onClose,
  onAddToDeck,
  hasCardInDeck,
  canPrevWord,
  canNextWord,
  onPrevWord,
  onNextWord,
}: WordPopupModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [showDeckPicker, setShowDeckPicker] = useState(false);
  const [addingDeckId, setAddingDeckId] = useState<string | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);
  const [existingDeckIds, setExistingDeckIds] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState(false);

  // Full-screen swipe tracking (works across Text, Views, and ScrollView)
  const scrollOffsetRef = useRef(0);
  const touchStartScrollYRef = useRef(0);
  const chromeTouchRef = useRef(false);
  const backdropTouchRef = useRef(false);

  const effectiveVocabId =
    context?.vocabId ??
    context?.token?.vid ??
    (context?.vocab
      ? `${context.vocab.language}:${context.vocab.simplified ?? context.vocab.lemma}`
      : null);

  useEffect(() => {
    setShowDeckPicker(false);
    setAddingDeckId(null);
    setAddedFeedback(null);
    setExistingDeckIds({});
    scrollOffsetRef.current = 0;
    touchStartScrollYRef.current = 0;
    chromeTouchRef.current = false;
    backdropTouchRef.current = false;
  }, [visible, effectiveVocabId]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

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

  const handlePickDeck = async (deck: Deck) => {
    if (!context) return;
    setAddingDeckId(deck.id);
    try {
      const ok = await onAddToDeck(deck.id, context);
      if (ok) {
        setExistingDeckIds((prev) => ({ ...prev, [deck.id]: true }));
        setAddedFeedback(`Đã thêm vào "${deck.name}"`);
        setShowDeckPicker(false);
      }
    } finally {
      setAddingDeckId(null);
    }
  };

  const swipeConfigRef = useRef<SwipeControllerConfig>({
    onSwipe: () => undefined,
  });
  swipeConfigRef.current = {
    enabled: visible && Boolean(context),
    thresholds: {
      hThreshold: 28,
      upThreshold: 40,
      downThreshold: 40,
      dominanceRatio: 1.05,
      vDominanceRatio: 1.15,
      maxCrossAxisForVertical: 80,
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
      if (!showDeckPicker) {
        // Capture below Android 8dp touch slop so JS wins over native ScrollView
        return absDx > 6 || absDy > 6;
      }
      // When deck picker list is open, keep vertical scroll usable unless starting on backdrop/chrome/top
      if (absDx > 6 && absDx >= absDy) return true;
      if (
        dy > 6 &&
        absDy > absDx * 1.25 &&
        (backdropTouchRef.current ||
          chromeTouchRef.current ||
          touchStartScrollYRef.current <= 24)
      ) {
        return true;
      }
      return false;
    },
    onSwipe: (direction) => {
      if (direction === 'right') {
        if (canPrevWord !== false) onPrevWord?.();
      } else if (direction === 'left') {
        if (canNextWord !== false) onNextWord?.();
      } else if (direction === 'up') {
        if (!showDeckPicker) {
          const autoDeck =
            defaultDeckId && defaultDeckId !== 'ask'
              ? decks.find((d) => d.id === defaultDeckId) ?? null
              : null;
          if (autoDeck && context) {
            void handlePickDeck(autoDeck);
          } else {
            setShowDeckPicker(true);
          }
        }
      } else if (direction === 'down') {
        onClose();
      }
    },
  };

  const swipeController = useRef(
    createFullScreenSwipeController(() => swipeConfigRef.current)
  ).current;

  useEffect(() => {
    swipeController.reset();
  }, [visible, effectiveVocabId, swipeController]);

  useEffect(() => {
    if (!visible || !showDeckPicker || !effectiveVocabId || !hasCardInDeck) return;
    let cancelled = false;
    Promise.all(
      decks.map(async (d) => [d.id, await hasCardInDeck(d.id, effectiveVocabId)] as const)
    ).then((pairs) => {
      if (cancelled) return;
      const map: Record<string, boolean> = {};
      for (const [id, exists] of pairs) map[id] = exists;
      setExistingDeckIds(map);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, showDeckPicker, effectiveVocabId, decks, hasCardInDeck]);

  if (!visible || !context) return null;

  const vocab = context.vocab;
  const token = context.token;
  const displayWord = token?.s || vocab?.lemma || '';
  const lemma = vocab?.lemma || token?.l || displayWord;
  const reading = vocab?.reading || token?.r || '';
  const hanViet = vocab?.han_viet || '';
  const level = vocab?.level ?? token?.lvl ?? null;
  const pos = vocab?.pos ?? '';
  const simplified = vocab?.simplified;
  const traditional = vocab?.traditional;
  const meaningsVi = vocab?.meanings_vi ?? [];
  const meaningsEn = vocab?.meanings_en ?? [];
  const levelColors = getLevelBadgeColors(theme, level);

  const handleSpeak = async () => {
    if (swipeController.wasSwipeHandled()) return;
    setSpeaking(true);
    try {
      await speakWord(lemma || displayWord, context.script, ttsRate);
    } finally {
      setSpeaking(false);
    }
  };

  const showFormsRow =
    context.language === 'zh' &&
    Boolean(simplified || traditional) &&
    simplified !== traditional;

  const bodyContent = (
    <>
            {/* Header row: Word + Audio + Close */}
            <View style={styles.headerRow}>
              <View style={styles.wordBlock}>
                <View style={styles.wordTitleRow}>
                  <Text style={[styles.wordText, { color: theme.text }]}>
                    {displayWord}
                  </Text>
                  {level ? (
                    <Badge
                      label={level}
                      bg={levelColors.bg}
                      fg={levelColors.fg}
                      border={levelColors.border}
                      size="md"
                    />
                  ) : null}
                </View>

                {reading ? (
                  <Text style={[styles.readingText, { color: theme.textSecondary }]}>
                    {reading}
                    {lemma && lemma !== displayWord ? `  ·  ${lemma}` : ''}
                  </Text>
                ) : lemma && lemma !== displayWord ? (
                  <Text style={[styles.readingText, { color: theme.textSecondary }]}>
                    Gốc từ: {lemma}
                  </Text>
                ) : null}

                {context.language !== 'de' && showHanViet && hanViet ? (
                  <View style={styles.hanVietRow}>
                    <Text style={[styles.hanVietLabel, { color: theme.textMuted }]}>
                      Hán-Việt:
                    </Text>
                    <Text style={[styles.hanVietValue, { color: theme.hanVietText }]}>
                      {hanViet}
                    </Text>
                  </View>
                ) : null}

                {pos ? (
                  <Text style={[styles.posText, { color: theme.textMuted }]}>
                    Từ loại: {pos}
                  </Text>
                ) : null}
              </View>

              <View style={styles.headerActions}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={handleSpeak}
                  style={[
                    styles.iconBtn,
                    {
                      backgroundColor: theme.primaryMuted,
                      borderColor: theme.primary + '33',
                    },
                  ]}
                  accessibilityLabel="Nghe phát âm"
                >
                  <Ionicons
                    name={speaking ? 'volume-high' : 'volume-medium-outline'}
                    size={22}
                    color={theme.primary}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    if (!swipeController.wasSwipeHandled()) onClose();
                  }}
                  style={[styles.iconBtn, { backgroundColor: theme.surfaceAlt }]}
                  accessibilityLabel="Đóng"
                >
                  <Ionicons name="close" size={20} color={theme.textSecondary} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Chinese Simplified / Traditional forms */}
            {showFormsRow ? (
              <View
                style={[
                  styles.formsCard,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.borderSubtle },
                ]}
              >
                <View style={styles.formItem}>
                  <Text style={[styles.formLabel, { color: theme.textMuted }]}>
                    Giản thể
                  </Text>
                  <Text style={[styles.formValue, { color: theme.text }]}>
                    {simplified ?? '—'}
                  </Text>
                </View>
                <View style={[styles.formDivider, { backgroundColor: theme.border }]} />
                <View style={styles.formItem}>
                  <Text style={[styles.formLabel, { color: theme.textMuted }]}>
                    Phồn thể
                  </Text>
                  <Text style={[styles.formValue, { color: theme.text }]}>
                    {traditional ?? '—'}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Meanings */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                NGHĨA TIẾNG VIỆT
              </Text>
              {meaningsVi.length > 0 ? (
                meaningsVi.map((m, i) => (
                  <Text key={`vi-${i}`} style={[styles.meaningVi, { color: theme.text }]}>
                    • {m}
                  </Text>
                ))
              ) : (
                <Text style={[styles.meaningEmpty, { color: theme.textMuted }]}>
                  Chưa có nghĩa tiếng Việt trong từ điển offline.
                </Text>
              )}

              <Text
                style={[
                  styles.sectionTitle,
                  { color: theme.textMuted, marginTop: spacing.md },
                ]}
              >
                ENGLISH
              </Text>
              {meaningsEn.length > 0 ? (
                <Text style={[styles.meaningEn, { color: theme.textSecondary }]}>
                  {meaningsEn.join('; ')}
                </Text>
              ) : (
                <Text style={[styles.meaningEmpty, { color: theme.textMuted }]}>
                  No English definition available.
                </Text>
              )}
            </View>

            {/* Feedback banner */}
            {addedFeedback ? (
              <View style={[styles.feedbackBar, { backgroundColor: theme.successBg }]}>
                <Ionicons name="checkmark-circle" size={18} color={theme.success} />
                <Text style={[styles.feedbackText, { color: theme.success }]}>
                  {addedFeedback}
                </Text>
              </View>
            ) : null}

            {/* Deck Picker */}
            {showDeckPicker ? (
              <View
                style={[
                  styles.deckPicker,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                <View style={styles.deckPickerHeader}>
                  <Text style={[styles.deckPickerTitle, { color: theme.text }]}>
                    Chọn bộ thẻ Flashcard
                  </Text>
                  <TouchableOpacity onPress={() => setShowDeckPicker(false)}>
                    <Text style={{ color: theme.textMuted, fontSize: 13 }}>Hủy</Text>
                  </TouchableOpacity>
                </View>
                {decks.length === 0 ? (
                  <Text style={[styles.meaningEmpty, { color: theme.textMuted }]}>
                    Chưa có bộ thẻ nào. Hãy tạo bộ thẻ ở tab Flashcards.
                  </Text>
                ) : (
                  decks.map((deck) => {
                    const exists = Boolean(existingDeckIds[deck.id]);
                    const isAdding = addingDeckId === deck.id;
                    return (
                      <TouchableOpacity
                        key={deck.id}
                        activeOpacity={0.75}
                        disabled={isAdding}
                        onPress={() => {
                          if (!swipeController.wasSwipeHandled()) {
                            void handlePickDeck(deck);
                          }
                        }}
                        style={[
                          styles.deckItem,
                          {
                            backgroundColor: theme.surface,
                            borderColor: theme.borderSubtle,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.deckItemName, { color: theme.text }]}>
                            {deck.name}
                          </Text>
                          {exists ? (
                            <Text style={{ color: theme.success, fontSize: 11.5 }}>
                              Đã có từ này trong bộ thẻ (bấm để thêm lại)
                            </Text>
                          ) : deck.description ? (
                            <Text
                              numberOfLines={1}
                              style={{ color: theme.textMuted, fontSize: 11.5 }}
                            >
                              {deck.description}
                            </Text>
                          ) : null}
                        </View>
                        {isAdding ? (
                          <ActivityIndicator size="small" color={theme.primary} />
                        ) : (
                          <Ionicons
                            name={exists ? 'checkmark-circle-outline' : 'add-circle-outline'}
                            size={22}
                            color={exists ? theme.success : theme.primary}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            ) : (() => {
              const autoDeck =
                defaultDeckId && defaultDeckId !== 'ask'
                  ? decks.find((d) => d.id === defaultDeckId) ?? null
                  : null;
              if (autoDeck) {
                const isAddingAuto = addingDeckId === autoDeck.id;
                return (
                  <View style={styles.autoDeckActionRow}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      disabled={isAddingAuto}
                      onPress={() => {
                        if (!swipeController.wasSwipeHandled()) {
                          void handlePickDeck(autoDeck);
                        }
                      }}
                      style={[
                        styles.addFlashcardBtn,
                        { backgroundColor: theme.primary, flex: 1 },
                      ]}
                    >
                      {isAddingAuto ? (
                        <ActivityIndicator size="small" color={theme.primaryText} />
                      ) : (
                        <Ionicons name="add" size={20} color={theme.primaryText} />
                      )}
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.addFlashcardText,
                          { color: theme.primaryText, flexShrink: 1 },
                        ]}
                      >
                        Thêm vào "{autoDeck.name}"
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => {
                        if (!swipeController.wasSwipeHandled()) {
                          setShowDeckPicker(true);
                        }
                      }}
                      style={[
                        styles.switchDeckBtn,
                        {
                          backgroundColor: theme.surfaceAlt,
                          borderColor: theme.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name="swap-horizontal-outline"
                        size={17}
                        color={theme.text}
                      />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '600',
                          color: theme.text,
                        }}
                      >
                        Đổi
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              }
              return (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    if (!swipeController.wasSwipeHandled()) {
                      setShowDeckPicker(true);
                    }
                  }}
                  style={[styles.addFlashcardBtn, { backgroundColor: theme.primary }]}
                >
                  <Ionicons name="add" size={20} color={theme.primaryText} />
                  <Text
                    style={[styles.addFlashcardText, { color: theme.primaryText }]}
                  >
                    Thêm vào Flashcard
                  </Text>
                </TouchableOpacity>
              );
            })()}
    </>
  );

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
            paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.xs),
          },
        ]}
      >
        <View onTouchStart={handleChromeTouchStart} style={styles.chromeArea}>
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Compact navigation + 4-way swipe hint */}
          <View style={styles.navHintRow}>
            {onPrevWord ? (
              <TouchableOpacity
                activeOpacity={0.7}
                disabled={canPrevWord === false}
                onPress={() => {
                  if (!swipeController.wasSwipeHandled()) onPrevWord();
                }}
                hitSlop={8}
                style={[
                  styles.navArrowBtn,
                  {
                    backgroundColor: theme.surfaceAlt,
                    opacity: canPrevWord === false ? 0.35 : 1,
                  },
                ]}
                accessibilityLabel="Từ trước"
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
              style={[styles.gestureHintText, { color: theme.textMuted }]}
            >
              Vuốt ← từ sau · → từ trước · ↑ thêm thẻ · ↓ đóng
            </Text>

            {onNextWord ? (
              <TouchableOpacity
                activeOpacity={0.7}
                disabled={canNextWord === false}
                onPress={() => {
                  if (!swipeController.wasSwipeHandled()) onNextWord();
                }}
                hitSlop={8}
                style={[
                  styles.navArrowBtn,
                  {
                    backgroundColor: theme.surfaceAlt,
                    opacity: canNextWord === false ? 0.35 : 1,
                  },
                ]}
                accessibilityLabel="Từ sau"
              >
                <Text style={[styles.navArrowText, { color: theme.text }]}>
                  ›
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.navArrowSpacer} />
            )}
          </View>
        </View>

        {showDeckPicker ? (
          <ScrollView
            style={styles.scrollView}
            overScrollMode="never"
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            scrollEventThrottle={16}
            onScroll={handleScroll}
          >
            {bodyContent}
          </ScrollView>
        ) : (
          <View style={[styles.scrollView, styles.scrollContent]}>
            {bodyContent}
          </View>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 24,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    flexDirection: 'column',
    overflow: 'hidden',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
  },
  chromeArea: {
    flexShrink: 0,
  },
  scrollView: {
    flexShrink: 1,
    flexGrow: 0,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.xs + 2,
  },
  autoDeckActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  switchDeckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md + 1,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  navHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  navArrowBtn: {
    width: 28,
    height: 24,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowSpacer: {
    width: 28,
    height: 24,
  },
  navArrowText: {
    fontSize: 18,
    lineHeight: 20,
    fontWeight: '700',
  },
  gestureHintText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '500',
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  wordBlock: {
    flex: 1,
  },
  wordTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  wordText: {
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '700',
  },
  readingText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    marginTop: 2,
  },
  hanVietRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  hanVietLabel: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  hanVietValue: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  posText: {
    fontSize: 12,
    marginTop: 3,
  },
  headerActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  formsCard: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  formItem: {
    flex: 1,
    alignItems: 'center',
  },
  formDivider: {
    width: StyleSheet.hairlineWidth,
    marginHorizontal: spacing.sm,
  },
  formLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
  },
  formValue: {
    fontSize: 20,
    fontWeight: '600',
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: spacing.xs,
  },
  meaningVi: {
    ...typography.bodyMedium,
    marginBottom: 3,
  },
  meaningEn: {
    ...typography.body,
  },
  meaningEmpty: {
    ...typography.body,
    fontStyle: 'italic',
  },
  feedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  feedbackText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  addFlashcardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.md + 1,
    borderRadius: radius.md,
  },
  addFlashcardText: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  deckPicker: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
  },
  deckPickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  deckPickerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  deckItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  deckItemName: {
    fontSize: 14.5,
    fontWeight: '600',
  },
});

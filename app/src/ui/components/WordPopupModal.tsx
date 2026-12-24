import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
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
  onClose: () => void;
  onChangeStatus?: (vocabId: string, status: WordStatus) => Promise<void> | void;
  onAddToDeck: (deckId: string, ctx: WordPopupContext) => Promise<boolean>;
  hasCardInDeck?: (deckId: string, vocabId: string) => Promise<boolean>;
  canPrevWord?: boolean;
  canNextWord?: boolean;
  onPrevWord?: () => void;
  onNextWord?: () => void;
}

export function WordPopupModal({
  visible,
  context,
  theme,
  ttsRate,
  showHanViet,
  decks,
  onClose,
  onAddToDeck,
  hasCardInDeck,
  canPrevWord,
  canNextWord,
  onPrevWord,
  onNextWord,
}: WordPopupModalProps) {
  const [showDeckPicker, setShowDeckPicker] = useState(false);
  const [addingDeckId, setAddingDeckId] = useState<string | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);
  const [existingDeckIds, setExistingDeckIds] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState(false);

  // Refs so PanResponder never captures stale closures
  const onCloseRef = useRef(onClose);
  const onPrevWordRef = useRef(onPrevWord);
  const onNextWordRef = useRef(onNextWord);
  const canPrevWordRef = useRef(canPrevWord);
  const canNextWordRef = useRef(canNextWord);
  const showDeckPickerRef = useRef(showDeckPicker);

  onCloseRef.current = onClose;
  onPrevWordRef.current = onPrevWord;
  onNextWordRef.current = onNextWord;
  canPrevWordRef.current = canPrevWord;
  canNextWordRef.current = canNextWord;
  showDeckPickerRef.current = showDeckPicker;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 18 || Math.abs(g.dy) > 22,
      onMoveShouldSetPanResponderCapture: (_, g) => {
        const absDx = Math.abs(g.dx);
        const absDy = Math.abs(g.dy);
        if (absDx > 18 && absDx > absDy) return true;
        if (!showDeckPickerRef.current && absDy > 22 && absDy > absDx) {
          return true;
        }
        return false;
      },
      onPanResponderRelease: (_, g) => {
        const absDx = Math.abs(g.dx);
        const absDy = Math.abs(g.dy);
        if (g.dx < -45 && absDx > absDy) {
          if (canPrevWordRef.current !== false) {
            onPrevWordRef.current?.();
          }
        } else if (g.dx > 45 && absDx > absDy) {
          if (canNextWordRef.current !== false) {
            onNextWordRef.current?.();
          }
        } else if (g.dy < -55 && absDy > absDx) {
          setShowDeckPicker(true);
        } else if (g.dy > 55 && absDy > absDx) {
          onCloseRef.current();
        }
      },
    })
  ).current;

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
  }, [visible, effectiveVocabId]);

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

  if (!context) return null;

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
    setSpeaking(true);
    try {
      await speakWord(lemma || displayWord, context.script, ttsRate);
    } finally {
      setSpeaking(false);
    }
  };

  const handlePickDeck = async (deck: Deck) => {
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

  const showFormsRow =
    context.language === 'zh' &&
    Boolean(simplified || traditional) &&
    simplified !== traditional;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: theme.backdrop }]}>
        <Pressable style={styles.dismissArea} onPress={onClose} />
        <View
          {...panResponder.panHandlers}
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surfaceElevated,
              borderColor: theme.border,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Compact navigation + 4-way swipe hint */}
          <View style={styles.navHintRow}>
            {onPrevWord ? (
              <TouchableOpacity
                activeOpacity={0.7}
                disabled={canPrevWord === false}
                onPress={onPrevWord}
                hitSlop={8}
                style={[
                  styles.navArrowBtn,
                  {
                    backgroundColor: theme.surfaceAlt,
                    opacity: canPrevWord === false ? 0.35 : 1,
                  },
                ]}
                accessibilityLabel="Từ bên trái"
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
              Vuốt ←/→ chuyển từ · ↑ thêm thẻ · ↓ đóng
            </Text>

            {onNextWord ? (
              <TouchableOpacity
                activeOpacity={0.7}
                disabled={canNextWord === false}
                onPress={onNextWord}
                hitSlop={8}
                style={[
                  styles.navArrowBtn,
                  {
                    backgroundColor: theme.surfaceAlt,
                    opacity: canNextWord === false ? 0.35 : 1,
                  },
                ]}
                accessibilityLabel="Từ bên phải"
              >
                <Text style={[styles.navArrowText, { color: theme.text }]}>
                  ›
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.navArrowSpacer} />
            )}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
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

                {showHanViet && hanViet ? (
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
                  onPress={onClose}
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
                        onPress={() => handlePickDeck(deck)}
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
            ) : (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setShowDeckPicker(true)}
                style={[styles.addFlashcardBtn, { backgroundColor: theme.primary }]}
              >
                <Ionicons name="add" size={20} color={theme.primaryText} />
                <Text
                  style={[styles.addFlashcardText, { color: theme.primaryText }]}
                >
                  Thêm vào Flashcard
                </Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    maxHeight: '84%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.xs + 2,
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

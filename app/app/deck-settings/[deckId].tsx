import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Card, Deck, DeckConfig, shareDeckAsApkg } from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { DeckOptionsForm } from '../../src/ui/components/DeckOptionsForm';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { radius, spacing } from '../../src/ui/theme';

type TabMode = 'options' | 'cards';

interface CardDraft {
  frontWord: string;
  reading: string;
  hanViet: string;
  level: string;
  meaningsVi: string;
  meaningsEn: string;
  exampleSentence: string;
  exampleTranslationVi: string;
}

const EMPTY_DRAFT: CardDraft = {
  frontWord: '',
  reading: '',
  hanViet: '',
  level: '',
  meaningsVi: '',
  meaningsEn: '',
  exampleSentence: '',
  exampleTranslationVi: '',
};

function splitListInput(raw: string): string[] {
  return raw
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const CardSeparator = () => <View style={{ height: spacing.sm }} />;

export default function DeckSettingsScreen() {
  const { deckId, tab } = useLocalSearchParams<{ deckId: string; tab?: string }>();
  const router = useRouter();
  const { repo, theme, bumpDataVersion } = useApp();

  const [activeTab, setActiveTab] = useState<TabMode>(
    tab === 'cards' ? 'cards' : 'options'
  );
  const [deck, setDeck] = useState<Deck | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Add/Edit card modal state
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  const [draft, setDraft] = useState<CardDraft>(EMPTY_DRAFT);
  const [savingCard, setSavingCard] = useState(false);

  useEffect(() => {
    if (tab === 'cards') {
      setActiveTab('cards');
    } else if (tab === 'options') {
      setActiveTab('options');
    }
  }, [tab]);

  const loadDeckAndCards = useCallback(async () => {
    if (!repo || !deckId) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const [d, cardList] = await Promise.all([
        repo.getDeckById(String(deckId)),
        repo.getCardsByDeck(String(deckId)),
      ]);
      setDeck(d);
      setCards(cardList);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [repo, deckId]);

  useEffect(() => {
    void loadDeckAndCards();
  }, [loadDeckAndCards]);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => {
      return (
        c.frontWord.toLowerCase().includes(q) ||
        c.reading.toLowerCase().includes(q) ||
        c.hanViet.toLowerCase().includes(q) ||
        c.meaningsVi.some((m) => m.toLowerCase().includes(q)) ||
        c.meaningsEn.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [cards, searchQuery]);

  const handleSave = async (updates: {
    name: string;
    description: string;
    config: DeckConfig;
  }) => {
    if (!repo || !deck) return;
    setSaving(true);
    try {
      const updated = await repo.updateDeck(deck.id, updates);
      if (updated) setDeck(updated);
      bumpDataVersion();
      Alert.alert('Đã lưu', 'Cài đặt bộ thẻ đã được cập nhật thành công.');
    } catch (err) {
      Alert.alert(
        'Lỗi lưu cài đặt',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportApkg = async () => {
    if (!repo || !deck || exporting) return;
    setExporting(true);
    try {
      const res = await shareDeckAsApkg(repo, deck.id);
      Alert.alert(
        'Xuất thành công',
        `Đã tạo file Anki .apkg (${res.cardCount} thẻ).`
      );
    } catch (err) {
      Alert.alert(
        'Không thể xuất .apkg',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setExporting(false);
    }
  };

  const handleResetDeck = () => {
    if (!repo || !deck) return;
    Alert.alert(
      'Đặt lại tiến độ?',
      `Toàn bộ lịch sử ôn tập của "${deck.name}" sẽ bị xóa và mọi thẻ trở về trạng thái Mới.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đặt lại',
          style: 'destructive',
          onPress: async () => {
            await repo.resetDeckProgress(deck.id);
            await loadDeckAndCards();
            bumpDataVersion();
            Alert.alert('Hoàn tất', 'Đã đặt lại toàn bộ thẻ về trạng thái Mới.');
          },
        },
      ]
    );
  };

  const handleDeleteDeck = () => {
    if (!repo || !deck) return;
    Alert.alert(
      'Xóa bộ thẻ?',
      `Bộ thẻ "${deck.name}" và tất cả flashcard bên trong sẽ bị xóa vĩnh viễn.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            await repo.deleteDeck(deck.id);
            bumpDataVersion();
            router.replace('/(tabs)/decks');
          },
        },
      ]
    );
  };

  const openAddCard = () => {
    setEditingCard(null);
    setDraft(EMPTY_DRAFT);
    setEditorVisible(true);
  };

  const openEditCard = (card: Card) => {
    setEditingCard(card);
    setDraft({
      frontWord: card.frontWord,
      reading: card.reading,
      hanViet: card.hanViet,
      level: card.level ? String(card.level) : '',
      meaningsVi: card.meaningsVi.join('; '),
      meaningsEn: card.meaningsEn.join('; '),
      exampleSentence: card.exampleSentence,
      exampleTranslationVi: card.exampleTranslationVi,
    });
    setEditorVisible(true);
  };

  const handleSaveCard = async () => {
    if (!repo || !deck || savingCard) return;
    const frontWord = draft.frontWord.trim();
    if (!frontWord) {
      Alert.alert('Thiếu từ mặt trước', 'Vui lòng nhập từ vựng hoặc nội dung mặt trước.');
      return;
    }
    setSavingCard(true);
    try {
      const meaningsVi = splitListInput(draft.meaningsVi);
      const meaningsEn = splitListInput(draft.meaningsEn);
      const level = draft.level.trim() || null;

      if (editingCard) {
        await repo.updateCardContent(editingCard.id, {
          frontWord,
          reading: draft.reading.trim(),
          hanViet: draft.hanViet.trim(),
          level,
          meaningsVi,
          meaningsEn,
          exampleSentence: draft.exampleSentence.trim(),
          exampleTranslationVi: draft.exampleTranslationVi.trim(),
        });
      } else {
        const lang = deck.language ?? 'ja';
        await repo.createCard({
          deckId: deck.id,
          language: lang,
          script: lang === 'ja' ? 'ja' : 'zh-Hans',
          frontWord,
          reading: draft.reading.trim(),
          hanViet: draft.hanViet.trim(),
          level,
          meaningsVi,
          meaningsEn,
          exampleSentence: draft.exampleSentence.trim(),
          exampleTranslationVi: draft.exampleTranslationVi.trim(),
        });
      }

      setEditorVisible(false);
      setEditingCard(null);
      await loadDeckAndCards();
      bumpDataVersion();
    } catch (err) {
      Alert.alert(
        'Lỗi lưu thẻ',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingCard(false);
    }
  };

  const handleToggleSuspendCard = async (card: Card) => {
    if (!repo) return;
    await repo.updateCardContent(card.id, { suspended: !card.suspended });
    await loadDeckAndCards();
    bumpDataVersion();
  };

  const handleDeleteCard = (card: Card) => {
    if (!repo) return;
    Alert.alert(
      'Xóa thẻ này?',
      `Xóa thẻ "${card.frontWord}" khỏi bộ thẻ "${deck?.name ?? ''}"?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            await repo.deleteCard(card.id);
            await loadDeckAndCards();
            bumpDataVersion();
          },
        },
      ]
    );
  };

  const getStateBadge = (card: Card) => {
    if (card.suspended) {
      return { label: 'Tạm dừng', bg: theme.surfaceAlt, fg: theme.textMuted };
    }
    switch (card.state) {
      case 'new':
        return { label: 'Mới', bg: theme.ankiNewBg, fg: theme.ankiNew };
      case 'learning':
      case 'relearning':
        return { label: 'Đang học', bg: theme.ankiLearningBg, fg: theme.ankiLearning };
      case 'review':
      default:
        return { label: 'Ôn tập', bg: theme.ankiReviewBg, fg: theme.ankiReview };
    }
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
        <EmptyState
          theme={theme}
          icon="alert-circle-outline"
          title="Không thể tải cài đặt bộ thẻ"
          subtitle={loadError}
          actionLabel="Quay lại"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  if (!deck) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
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

  const inputStyle = [
    styles.input,
    {
      backgroundColor: theme.surfaceAlt,
      color: theme.text,
      borderColor: theme.borderSubtle,
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <JsStack.Screen
        options={{
          title: `Bộ thẻ · ${deck.name}`,
        }}
      />

      {/* 2-segment Tab Switcher */}
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
          },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setActiveTab('options')}
          style={[
            styles.tabBtn,
            {
              backgroundColor:
                activeTab === 'options' ? theme.primaryMuted : theme.surfaceAlt,
              borderColor:
                activeTab === 'options' ? theme.primary : theme.borderSubtle,
            },
          ]}
        >
          <Ionicons
            name="options-outline"
            size={16}
            color={activeTab === 'options' ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.tabText,
              {
                color:
                  activeTab === 'options' ? theme.primary : theme.textSecondary,
              },
            ]}
          >
            Cài đặt
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setActiveTab('cards')}
          style={[
            styles.tabBtn,
            {
              backgroundColor:
                activeTab === 'cards' ? theme.primaryMuted : theme.surfaceAlt,
              borderColor:
                activeTab === 'cards' ? theme.primary : theme.borderSubtle,
            },
          ]}
        >
          <Ionicons
            name="list-outline"
            size={16}
            color={activeTab === 'cards' ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.tabText,
              {
                color:
                  activeTab === 'cards' ? theme.primary : theme.textSecondary,
              },
            ]}
          >
            Quản lý thẻ ({cards.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'options' ? (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <DeckOptionsForm
            deck={deck}
            theme={theme}
            saving={saving}
            exporting={exporting}
            onSave={handleSave}
            onExportApkg={() => void handleExportApkg()}
            onResetDeck={handleResetDeck}
            onDeleteDeck={handleDeleteDeck}
          />
        </ScrollView>
      ) : (
        <View style={styles.cardsContainer}>
          {/* Search & Add bar */}
          <View style={styles.cardsTopRow}>
            <View
              style={[
                styles.searchWrap,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <Ionicons name="search" size={16} color={theme.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Tìm từ, phiên âm, nghĩa..."
                placeholderTextColor={theme.textMuted}
                style={[styles.searchInput, { color: theme.text }]}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={16} color={theme.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={openAddCard}
              style={[styles.addBtn, { backgroundColor: theme.primary }]}
            >
              <Ionicons name="add" size={18} color={theme.primaryText} />
              <Text style={[styles.addBtnText, { color: theme.primaryText }]}>
                Thêm thẻ
              </Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={filteredCards}
            keyExtractor={(c) => c.id}
            contentContainerStyle={styles.cardsListContent}
            ItemSeparatorComponent={CardSeparator}
            ListEmptyComponent={
              <EmptyState
                theme={theme}
                icon="documents-outline"
                title={searchQuery ? 'Không tìm thấy thẻ phù hợp' : 'Bộ thẻ chưa có từ nào'}
                subtitle={
                  searchQuery
                    ? 'Hãy thử từ khóa khác.'
                    : 'Nhấn "Thêm thẻ" để tạo flashcard mới hoặc thêm từ khi đọc báo/truyện.'
                }
              />
            }
            renderItem={({ item }) => {
              const badge = getStateBadge(item);
              return (
                <View
                  style={[
                    styles.cardItem,
                    {
                      backgroundColor: theme.card,
                      borderColor: theme.borderSubtle,
                      opacity: item.suspended ? 0.65 : 1,
                    },
                  ]}
                >
                  <View style={styles.cardItemTop}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.cardWordRow}>
                        <Text style={[styles.cardWord, { color: theme.text }]}>
                          {item.frontWord}
                        </Text>
                        {item.level ? (
                          <Badge
                            label={String(item.level)}
                            bg={theme.surfaceAlt}
                            fg={theme.textSecondary}
                          />
                        ) : null}
                        <Badge
                          label={badge.label}
                          bg={badge.bg}
                          fg={badge.fg}
                        />
                      </View>
                      {item.reading ? (
                        <Text
                          style={[styles.cardReading, { color: theme.textSecondary }]}
                        >
                          {item.reading}
                          {item.hanViet ? ` · ${item.hanViet}` : ''}
                        </Text>
                      ) : item.hanViet ? (
                        <Text
                          style={[styles.cardReading, { color: theme.hanVietText }]}
                        >
                          {item.hanViet}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  {item.meaningsVi.length > 0 ? (
                    <Text
                      numberOfLines={2}
                      style={[styles.cardMeaning, { color: theme.text }]}
                    >
                      {item.meaningsVi.join(' · ')}
                    </Text>
                  ) : item.meaningsEn.length > 0 ? (
                    <Text
                      numberOfLines={2}
                      style={[styles.cardMeaning, { color: theme.textSecondary }]}
                    >
                      {item.meaningsEn.join('; ')}
                    </Text>
                  ) : null}

                  <View
                    style={[styles.cardActions, { borderTopColor: theme.divider }]}
                  >
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => openEditCard(item)}
                      style={styles.cardActionBtn}
                    >
                      <Ionicons name="create-outline" size={15} color={theme.primary} />
                      <Text style={[styles.cardActionText, { color: theme.primary }]}>
                        Sửa
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => void handleToggleSuspendCard(item)}
                      style={styles.cardActionBtn}
                    >
                      <Ionicons
                        name={item.suspended ? 'play-outline' : 'pause-outline'}
                        size={15}
                        color={theme.textSecondary}
                      />
                      <Text
                        style={[styles.cardActionText, { color: theme.textSecondary }]}
                      >
                        {item.suspended ? 'Bỏ tạm dừng' : 'Tạm dừng'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => handleDeleteCard(item)}
                      style={styles.cardActionBtn}
                    >
                      <Ionicons name="trash-outline" size={15} color={theme.danger} />
                      <Text style={[styles.cardActionText, { color: theme.danger }]}>
                        Xóa
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
          />
        </View>
      )}

      {/* Add / Edit Card Modal */}
      <Modal
        visible={editorVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setEditorVisible(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={styles.modalDismiss}
            onPress={() => setEditorVisible(false)}
          />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {editingCard ? 'Sửa thẻ Flashcard' : 'Thêm thẻ mới'}
              </Text>
              <TouchableOpacity
                onPress={() => setEditorVisible(false)}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalForm}
            >
              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Từ mặt trước *
                </Text>
                <TextInput
                  value={draft.frontWord}
                  onChangeText={(v) => setDraft((d) => ({ ...d, frontWord: v }))}
                  placeholder="vd: 森 hoặc 经济"
                  placeholderTextColor={theme.textMuted}
                  style={inputStyle}
                />
              </View>

              <View style={styles.twoCol}>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>
                    Phiên âm
                  </Text>
                  <TextInput
                    value={draft.reading}
                    onChangeText={(v) => setDraft((d) => ({ ...d, reading: v }))}
                    placeholder="vd: もり / jīngjì"
                    placeholderTextColor={theme.textMuted}
                    style={inputStyle}
                  />
                </View>
                <View style={[styles.field, { width: 100 }]}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>
                    Cấp độ
                  </Text>
                  <TextInput
                    value={draft.level}
                    onChangeText={(v) => setDraft((d) => ({ ...d, level: v }))}
                    placeholder="N3 / HSK4"
                    placeholderTextColor={theme.textMuted}
                    style={inputStyle}
                  />
                </View>
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Âm Hán-Việt
                </Text>
                <TextInput
                  value={draft.hanViet}
                  onChangeText={(v) => setDraft((d) => ({ ...d, hanViet: v }))}
                  placeholder="vd: SÂM / KINH TẾ"
                  placeholderTextColor={theme.textMuted}
                  style={inputStyle}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Nghĩa tiếng Việt (ngăn cách bởi dấu ;)
                </Text>
                <TextInput
                  value={draft.meaningsVi}
                  onChangeText={(v) => setDraft((d) => ({ ...d, meaningsVi: v }))}
                  placeholder="vd: khu rừng; rừng rậm"
                  placeholderTextColor={theme.textMuted}
                  multiline
                  style={[inputStyle, { minHeight: 56, textAlignVertical: 'top' }]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Nghĩa tiếng Anh (tùy chọn)
                </Text>
                <TextInput
                  value={draft.meaningsEn}
                  onChangeText={(v) => setDraft((d) => ({ ...d, meaningsEn: v }))}
                  placeholder="vd: forest; woods"
                  placeholderTextColor={theme.textMuted}
                  style={inputStyle}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Câu ví dụ (tùy chọn)
                </Text>
                <TextInput
                  value={draft.exampleSentence}
                  onChangeText={(v) =>
                    setDraft((d) => ({ ...d, exampleSentence: v }))
                  }
                  placeholder="Câu chứa từ vựng"
                  placeholderTextColor={theme.textMuted}
                  multiline
                  style={[inputStyle, { minHeight: 52, textAlignVertical: 'top' }]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>
                  Dịch câu ví dụ (tùy chọn)
                </Text>
                <TextInput
                  value={draft.exampleTranslationVi}
                  onChangeText={(v) =>
                    setDraft((d) => ({ ...d, exampleTranslationVi: v }))
                  }
                  placeholder="Bản dịch tiếng Việt của câu ví dụ"
                  placeholderTextColor={theme.textMuted}
                  multiline
                  style={[inputStyle, { minHeight: 52, textAlignVertical: 'top' }]}
                />
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={savingCard}
                onPress={() => void handleSaveCard()}
                style={[styles.saveCardBtn, { backgroundColor: theme.primary }]}
              >
                {savingCard ? (
                  <ActivityIndicator size="small" color={theme.primaryText} />
                ) : (
                  <Text
                    style={[styles.saveCardBtnText, { color: theme.primaryText }]}
                  >
                    {editingCard ? 'Lưu thay đổi' : 'Thêm vào bộ thẻ'}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  tabBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  tabText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl * 1.5,
  },
  cardsContainer: {
    flex: 1,
  },
  cardsTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    height: 40,
    borderRadius: radius.md,
  },
  addBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  cardsListContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  cardItem: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.xs + 2,
  },
  cardItemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardWordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardWord: {
    fontSize: 18,
    fontWeight: '700',
  },
  cardReading: {
    fontSize: 13,
    fontWeight: '500',
  },
  cardMeaning: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    marginTop: 2,
  },
  cardActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  cardActionText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.xxl,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  modalForm: {
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  field: {
    gap: 4,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  input: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 14.5,
  },
  saveCardBtn: {
    marginTop: spacing.xs,
    paddingVertical: spacing.md + 1,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  saveCardBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});

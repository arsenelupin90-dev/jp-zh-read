import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DeckWithStats,
  Language,
  pickAndImportApkg,
  SRSAlgorithm,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { radius, spacing, typography } from '../../src/ui/theme';

export default function DecksScreen() {
  const router = useRouter();
  const { repo, theme, dataVersion, bumpDataVersion } = useApp();

  const [decks, setDecks] = useState<DeckWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);

  // Create Deck Modal state
  const [createVisible, setCreateVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newLang, setNewLang] = useState<Language | null>('ja');
  const [newAlgo, setNewAlgo] = useState<SRSAlgorithm>('fsrs');
  const [creating, setCreating] = useState(false);

  const loadDecks = useCallback(async () => {
    if (!repo) return;
    try {
      const list = await repo.getDecksWithStats();
      setDecks(list);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [repo]);

  useEffect(() => {
    void loadDecks();
  }, [loadDecks, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void loadDecks();
    }, [loadDecks])
  );

  const handleRefresh = () => {
    setRefreshing(true);
    void loadDecks();
  };

  const handleCreateDeck = async () => {
    if (!repo) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      Alert.alert('Thiếu tên bộ thẻ', 'Vui lòng nhập tên bộ thẻ mới.');
      return;
    }
    setCreating(true);
    try {
      await repo.createDeck(
        trimmed,
        newDesc.trim(),
        { algorithm: newAlgo },
        newLang
      );
      setNewName('');
      setNewDesc('');
      setCreateVisible(false);
      bumpDataVersion();
      await loadDecks();
    } catch (err) {
      Alert.alert(
        'Lỗi tạo bộ thẻ',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setCreating(false);
    }
  };

  const handleImportApkg = async () => {
    if (!repo || importing) return;
    setImporting(true);
    try {
      const result = await pickAndImportApkg(repo);
      if (result) {
        bumpDataVersion();
        await loadDecks();
        Alert.alert(
          'Nhập thành công',
          `Đã nhập bộ thẻ "${result.deckName}" với ${result.importedCards} thẻ.`
        );
      }
    } catch (err) {
      Alert.alert(
        'Không thể nhập file .apkg',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setImporting(false);
    }
  };

  const totalDueSummary = decks.reduce(
    (acc, d) => ({
      newDue: acc.newDue + d.newDue,
      learningDue: acc.learningDue + d.learningDue,
      reviewDue: acc.reviewDue + d.reviewDue,
    }),
    { newDue: 0, learningDue: 0, reviewDue: 0 }
  );

  const renderDeck = ({ item }: { item: DeckWithStats }) => {
    return (
      <View
        style={[
          styles.deckCard,
          {
            backgroundColor: theme.card,
            borderColor: theme.borderSubtle,
          },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() =>
            router.push({
              pathname: '/study/[deckId]',
              params: { deckId: item.id },
            })
          }
          style={styles.deckMainTouch}
        >
          <View style={styles.deckTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.deckName, { color: theme.text }]}>
                {item.name}
              </Text>
              {item.description ? (
                <Text
                  numberOfLines={2}
                  style={[styles.deckDesc, { color: theme.textSecondary }]}
                >
                  {item.description}
                </Text>
              ) : null}
            </View>
            <Badge
              label={item.config.algorithm === 'fsrs' ? 'FSRS' : 'SM-2'}
              bg={theme.primaryMuted}
              fg={theme.primary}
            />
          </View>

          {/* Anki Due Counters */}
          <View style={styles.countersRow}>
            <View style={styles.counterItem}>
              <Text style={[styles.counterValue, { color: theme.ankiNew }]}>
                {item.newDue}
              </Text>
              <Text style={[styles.counterLabel, { color: theme.textMuted }]}>
                Mới
              </Text>
            </View>
            <View style={styles.counterItem}>
              <Text
                style={[styles.counterValue, { color: theme.ankiLearning }]}
              >
                {item.learningDue}
              </Text>
              <Text style={[styles.counterLabel, { color: theme.textMuted }]}>
                Đang học
              </Text>
            </View>
            <View style={styles.counterItem}>
              <Text style={[styles.counterValue, { color: theme.ankiReview }]}>
                {item.reviewDue}
              </Text>
              <Text style={[styles.counterLabel, { color: theme.textMuted }]}>
                Ôn tập
              </Text>
            </View>
            <View style={styles.counterDivider} />
            <View style={styles.counterItem}>
              <Text style={[styles.counterValue, { color: theme.textSecondary }]}>
                {item.totalCards}
              </Text>
              <Text style={[styles.counterLabel, { color: theme.textMuted }]}>
                Tổng thẻ
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* Quick Actions Footer */}
        <View
          style={[
            styles.deckFooter,
            { borderTopColor: theme.divider },
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() =>
              router.push({
                pathname: '/study/[deckId]',
                params: { deckId: item.id },
              })
            }
            style={[
              styles.studyBtn,
              {
                backgroundColor:
                  item.totalDue > 0 ? theme.primary : theme.surfaceAlt,
              },
            ]}
          >
            <Ionicons
              name="play"
              size={15}
              color={
                item.totalDue > 0 ? theme.primaryText : theme.textSecondary
              }
            />
            <Text
              style={[
                styles.studyBtnText,
                {
                  color:
                    item.totalDue > 0 ? theme.primaryText : theme.textSecondary,
                },
              ]}
            >
              {item.totalDue > 0 ? `Học ngay (${item.totalDue})` : 'Xem bộ thẻ'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() =>
              router.push({
                pathname: '/deck-settings/[deckId]',
                params: { deckId: item.id, tab: 'cards' },
              })
            }
            style={[
              styles.settingsBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <Ionicons
              name="list-outline"
              size={17}
              color={theme.textSecondary}
            />
            <Text
              style={[styles.settingsBtnText, { color: theme.textSecondary }]}
            >
              Thẻ
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() =>
              router.push({
                pathname: '/deck-settings/[deckId]',
                params: { deckId: item.id },
              })
            }
            style={[
              styles.settingsBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={17}
              color={theme.textSecondary}
            />
            <Text
              style={[styles.settingsBtnText, { color: theme.textSecondary }]}
            >
              Tùy chọn
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Summary & Action Header */}
      <View
        style={[
          styles.topSummary,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
          },
        ]}
      >
        <View style={styles.summaryStats}>
          <View
            style={[styles.summaryPill, { backgroundColor: theme.ankiNewBg }]}
          >
            <Text style={[styles.summaryNum, { color: theme.ankiNew }]}>
              {totalDueSummary.newDue}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.ankiNew }]}>
              Mới
            </Text>
          </View>
          <View
            style={[
              styles.summaryPill,
              { backgroundColor: theme.ankiLearningBg },
            ]}
          >
            <Text style={[styles.summaryNum, { color: theme.ankiLearning }]}>
              {totalDueSummary.learningDue}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.ankiLearning }]}>
              Đang học
            </Text>
          </View>
          <View
            style={[
              styles.summaryPill,
              { backgroundColor: theme.ankiReviewBg },
            ]}
          >
            <Text style={[styles.summaryNum, { color: theme.ankiReview }]}>
              {totalDueSummary.reviewDue}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.ankiReview }]}>
              Ôn tập
            </Text>
          </View>
        </View>

        <View style={styles.topActions}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setCreateVisible(true)}
            style={[styles.actionBtn, { backgroundColor: theme.primary }]}
          >
            <Ionicons name="add" size={18} color={theme.primaryText} />
            <Text
              style={[styles.actionBtnText, { color: theme.primaryText }]}
            >
              Tạo bộ thẻ
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={importing}
            onPress={handleImportApkg}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.border,
                borderWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            {importing ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <Ionicons
                name="download-outline"
                size={17}
                color={theme.primary}
              />
            )}
            <Text style={[styles.actionBtnText, { color: theme.text }]}>
              Nhập .apkg
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={decks}
          keyExtractor={(d) => d.id}
          renderItem={renderDeck}
          contentContainerStyle={[
            styles.listContent,
            decks.length === 0 && styles.emptyList,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.primary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              theme={theme}
              icon="layers-outline"
              title="Chưa có bộ thẻ nào"
              subtitle="Tạo bộ thẻ mới hoặc nhập file Anki (.apkg) để bắt đầu ôn tập ngắt quãng."
              actionLabel="Tạo bộ thẻ đầu tiên"
              onAction={() => setCreateVisible(true)}
            />
          }
        />
      )}

      {/* Create Deck Modal */}
      <Modal
        visible={createVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateVisible(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setCreateVisible(false)}
          />
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Tạo bộ thẻ mới
            </Text>

            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                Tên bộ thẻ
              </Text>
              <TextInput
                value={newName}
                onChangeText={setNewName}
                placeholder="Ví dụ: JLPT N2 Đọc báo"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceAlt,
                    color: theme.text,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              />
            </View>

            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                Mô tả (tùy chọn)
              </Text>
              <TextInput
                value={newDesc}
                onChangeText={setNewDesc}
                placeholder="Ghi chú về bộ thẻ..."
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceAlt,
                    color: theme.text,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              />
            </View>

            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                Ngôn ngữ chính
              </Text>
              <View style={styles.segRow}>
                {(
                  [
                    { key: 'ja', label: 'Tiếng Nhật' },
                    { key: 'zh', label: 'Tiếng Trung' },
                    { key: null, label: 'Hỗn hợp' },
                  ] as Array<{ key: Language | null; label: string }>
                ).map((opt) => {
                  const active = newLang === opt.key;
                  return (
                    <TouchableOpacity
                      key={String(opt.key)}
                      onPress={() => setNewLang(opt.key)}
                      style={[
                        styles.segItem,
                        {
                          backgroundColor: active
                            ? theme.primaryMuted
                            : theme.surfaceAlt,
                          borderColor: active
                            ? theme.primary
                            : theme.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segText,
                          { color: active ? theme.primary : theme.textSecondary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                Thuật toán mặc định
              </Text>
              <View style={styles.segRow}>
                {(['fsrs', 'sm2'] as SRSAlgorithm[]).map((alg) => {
                  const active = newAlgo === alg;
                  return (
                    <TouchableOpacity
                      key={alg}
                      onPress={() => setNewAlgo(alg)}
                      style={[
                        styles.segItem,
                        {
                          backgroundColor: active
                            ? theme.primaryMuted
                            : theme.surfaceAlt,
                          borderColor: active
                            ? theme.primary
                            : theme.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segText,
                          { color: active ? theme.primary : theme.textSecondary },
                        ]}
                      >
                        {alg === 'fsrs' ? 'FSRS (Khuyên dùng)' : 'SM-2 (Cổ điển)'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setCreateVisible(false)}
                style={[styles.modalBtn, { backgroundColor: theme.surfaceAlt }]}
              >
                <Text style={{ color: theme.textSecondary, fontWeight: '600' }}>
                  Hủy
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={creating}
                onPress={handleCreateDeck}
                style={[styles.modalBtn, { backgroundColor: theme.primary }]}
              >
                {creating ? (
                  <ActivityIndicator size="small" color={theme.primaryText} />
                ) : (
                  <Text style={{ color: theme.primaryText, fontWeight: '700' }}>
                    Tạo mới
                  </Text>
                )}
              </TouchableOpacity>
            </View>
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
  topSummary: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  summaryStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  summaryPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  summaryNum: {
    fontSize: 20,
    fontWeight: '700',
  },
  summaryLbl: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  topActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  emptyList: {
    flexGrow: 1,
  },
  deckCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  deckMainTouch: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  deckTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  deckName: {
    ...typography.sectionTitle,
    fontSize: 18,
  },
  deckDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  countersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  counterItem: {
    alignItems: 'flex-start',
  },
  counterValue: {
    fontSize: 19,
    fontWeight: '700',
  },
  counterLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  counterDivider: {
    flex: 1,
  },
  deckFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  studyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm + 1,
    borderRadius: radius.md,
  },
  studyBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  settingsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 1,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  settingsBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xl,
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.sectionTitle,
    fontSize: 19,
  },
  field: {
    gap: 5,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  input: {
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 15,
  },
  segRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segItem: {
    flex: 1,
    paddingVertical: spacing.sm + 1,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
  },
  segText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  modalBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
});

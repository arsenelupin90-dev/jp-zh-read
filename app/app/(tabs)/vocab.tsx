import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  Deck,
  Language,
  VocabLevel,
  VocabWithStatus,
  WordStatus,
} from '../../src/core';
import { speakWord } from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import {
  WordPopupContext,
  WordPopupModal,
} from '../../src/ui/components/WordPopupModal';
import {
  getLevelBadgeColors,
  getStatusBadgeColors,
  getStatusLabel,
  radius,
  spacing,
  typography,
} from '../../src/ui/theme';

const JA_LEVELS: VocabLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
const ZH_LEVELS: VocabLevel[] = [
  'HSK1',
  'HSK2',
  'HSK3',
  'HSK4',
  'HSK5',
  'HSK6',
  'HSK7-9',
];

export default function VocabScreen() {
  const {
    repo,
    theme,
    settings,
    wordStatuses,
    setWordStatus,
    dataVersion,
    bumpDataVersion,
  } = useApp();

  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | Language>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | VocabLevel>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | WordStatus>('all');
  const [items, setItems] = useState<VocabWithStatus[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [loading, setLoading] = useState(true);
  const [popupCtx, setPopupCtx] = useState<WordPopupContext | null>(null);

  const levelOptions = useMemo<VocabLevel[]>(() => {
    if (langFilter === 'ja') return JA_LEVELS;
    if (langFilter === 'zh') return ZH_LEVELS;
    return [...JA_LEVELS, ...ZH_LEVELS];
  }, [langFilter]);

  const loadData = useCallback(async () => {
    if (!repo) return;
    setLoading(true);
    try {
      const [list, deckList] = await Promise.all([
        repo.searchVocab({
          language: langFilter === 'all' ? undefined : langFilter,
          level: levelFilter === 'all' ? undefined : levelFilter,
          status: statusFilter === 'all' ? undefined : statusFilter,
          search: search.trim() || undefined,
          limit: 300,
        }),
        repo.getDecks(),
      ]);
      setItems(list);
      setDecks(deckList);
    } finally {
      setLoading(false);
    }
  }, [repo, langFilter, levelFilter, statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 120);
    return () => clearTimeout(timer);
  }, [loadData, dataVersion]);

  const handleSelectLang = (next: 'all' | Language) => {
    setLangFilter(next);
    if (
      next === 'ja' &&
      levelFilter !== 'all' &&
      !JA_LEVELS.includes(levelFilter)
    ) {
      setLevelFilter('all');
    } else if (
      next === 'zh' &&
      levelFilter !== 'all' &&
      !ZH_LEVELS.includes(levelFilter)
    ) {
      setLevelFilter('all');
    }
  };

  const handleOpenVocab = (item: VocabWithStatus) => {
    setPopupCtx({
      vocabId: item.id,
      vocab: item,
      language: item.language,
      script: item.language === 'ja' ? 'ja' : 'zh-Hans',
    });
  };

  const handleAddToDeck = async (
    deckId: string,
    ctx: WordPopupContext
  ): Promise<boolean> => {
    if (!repo || !ctx.vocab || !ctx.vocabId) return false;
    await repo.createCardFromVocab(deckId, ctx.vocabId, ctx.vocab, {
      script: ctx.script,
    });
    bumpDataVersion();
    return true;
  };

  const renderItem = ({ item }: { item: VocabWithStatus }) => {
    const status = wordStatuses[item.id] ?? item.status ?? 'new';
    const levelColors = getLevelBadgeColors(theme, item.level);
    const statusColors = getStatusBadgeColors(theme, status);

    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => handleOpenVocab(item)}
        style={[
          styles.rowCard,
          {
            backgroundColor: theme.card,
            borderColor: theme.borderSubtle,
          },
        ]}
      >
        <View style={styles.rowMain}>
          <View style={styles.wordLine}>
            <Text style={[styles.lemmaText, { color: theme.text }]}>
              {item.lemma}
            </Text>
            {item.reading ? (
              <Text
                style={[styles.readingText, { color: theme.textSecondary }]}
              >
                {item.reading}
              </Text>
            ) : null}
          </View>

          <View style={styles.badgeLine}>
            {item.level ? (
              <Badge
                label={item.level}
                bg={levelColors.bg}
                fg={levelColors.fg}
                border={levelColors.border}
              />
            ) : null}
            <Badge
              label={getStatusLabel(status)}
              bg={statusColors.bg}
              fg={statusColors.fg}
            />
            {item.han_viet ? (
              <Text style={[styles.hanVietText, { color: theme.hanVietText }]}>
                {item.han_viet}
              </Text>
            ) : null}
          </View>

          <Text
            numberOfLines={1}
            style={[styles.meaningText, { color: theme.textSecondary }]}
          >
            {item.meanings_vi.length > 0
              ? item.meanings_vi.join(', ')
              : item.meanings_en.join(', ') || 'Chưa có nghĩa'}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() =>
            void speakWord(
              item.lemma,
              item.language === 'ja' ? 'ja' : 'zh-Hans',
              settings.defaultTtsRate
            )
          }
          style={[styles.audioIcon, { backgroundColor: theme.primaryMuted }]}
          hitSlop={6}
        >
          <Ionicons name="volume-medium" size={18} color={theme.primary} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Search & Filters */}
      <View
        style={[
          styles.filterBar,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
          },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: theme.surfaceAlt,
              borderColor: theme.borderSubtle,
            },
          ]}
        >
          <Ionicons name="search" size={18} color={theme.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Tìm từ, phiên âm, Hán-Việt, nghĩa..."
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={theme.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Language & Status Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipScroll}
        >
          {(
            [
              { key: 'all', label: 'Mọi ngôn ngữ' },
              { key: 'ja', label: 'Tiếng Nhật' },
              { key: 'zh', label: 'Tiếng Trung' },
            ] as Array<{ key: 'all' | Language; label: string }>
          ).map((f) => {
            const active = langFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                onPress={() => handleSelectLang(f.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.primary : theme.surfaceAlt,
                    borderColor: active ? theme.primary : theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? theme.primaryText : theme.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}

          <View style={[styles.chipSep, { backgroundColor: theme.divider }]} />

          {(
            [
              { key: 'all', label: 'Mọi trạng thái' },
              { key: 'new', label: 'Chưa biết' },
              { key: 'learning', label: 'Đang học' },
              { key: 'known', label: 'Đã thuộc' },
            ] as Array<{ key: 'all' | WordStatus; label: string }>
          ).map((s) => {
            const active = statusFilter === s.key;
            return (
              <TouchableOpacity
                key={s.key}
                onPress={() => setStatusFilter(s.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active
                      ? theme.primaryMuted
                      : theme.surfaceAlt,
                    borderColor: active ? theme.primary : theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {s.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* JLPT / HSK 3.0 Level row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipScroll}
        >
          <TouchableOpacity
            onPress={() => setLevelFilter('all')}
            style={[
              styles.levelChip,
              {
                backgroundColor:
                  levelFilter === 'all' ? theme.primaryMuted : 'transparent',
                borderColor:
                  levelFilter === 'all' ? theme.primary : theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.levelChipText,
                {
                  color:
                    levelFilter === 'all'
                      ? theme.primary
                      : theme.textSecondary,
                },
              ]}
            >
              Mọi cấp độ
            </Text>
          </TouchableOpacity>
          {levelOptions.map((lvl) => {
            const active = levelFilter === lvl;
            const colors = getLevelBadgeColors(theme, lvl);
            return (
              <TouchableOpacity
                key={lvl}
                onPress={() => setLevelFilter(lvl)}
                style={[
                  styles.levelChip,
                  {
                    backgroundColor: active ? colors.bg : 'transparent',
                    borderColor: active ? colors.fg : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.levelChipText,
                    { color: active ? colors.fg : theme.textSecondary },
                  ]}
                >
                  {lvl}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Result Count */}
      <View style={styles.countBar}>
        <Text style={[styles.countText, { color: theme.textMuted }]}>
          {items.length} từ vựng offline
        </Text>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            items.length === 0 && styles.emptyList,
          ]}
          ListEmptyComponent={
            <EmptyState
              theme={theme}
              icon="book-outline"
              title="Không tìm thấy từ vựng"
              subtitle="Thử xóa từ khóa tìm kiếm hoặc nới rộng bộ lọc cấp độ / trạng thái."
              actionLabel="Đặt lại bộ lọc"
              onAction={() => {
                setSearch('');
                setLangFilter('all');
                setLevelFilter('all');
                setStatusFilter('all');
              }}
            />
          }
        />
      )}

      <WordPopupModal
        visible={Boolean(popupCtx)}
        context={popupCtx}
        theme={theme}
        ttsRate={settings.defaultTtsRate}
        showHanViet={settings.showHanViet}
        wordStatus={
          popupCtx?.vocabId ? wordStatuses[popupCtx.vocabId] ?? 'new' : 'new'
        }
        decks={decks}
        onClose={() => setPopupCtx(null)}
        onChangeStatus={(vocabId, st) => void setWordStatus(vocabId, st)}
        onAddToDeck={handleAddToDeck}
        hasCardInDeck={
          repo
            ? (deckId, vocabId) => repo.hasCardForWord(deckId, vocabId)
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  filterBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm + 2,
    gap: spacing.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    padding: 0,
  },
  chipScroll: {
    paddingHorizontal: spacing.lg,
    gap: 6,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  chipSep: {
    width: 1,
    height: 18,
    marginHorizontal: 2,
  },
  levelChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  levelChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  countBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  emptyList: {
    flexGrow: 1,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.md,
  },
  rowMain: {
    flex: 1,
    gap: 4,
  },
  wordLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  lemmaText: {
    ...typography.cardTitle,
    fontSize: 19,
    lineHeight: 24,
  },
  readingText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  badgeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  hanVietText: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  meaningText: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  audioIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

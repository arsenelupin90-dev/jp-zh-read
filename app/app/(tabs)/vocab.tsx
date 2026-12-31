import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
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
} from '../../src/core';
import { speakWord } from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import {
  PickerModal,
  PickerOption,
  PickerTrigger,
} from '../../src/ui/components/PickerModal';
import {
  WordPopupContext,
  WordPopupModal,
} from '../../src/ui/components/WordPopupModal';
import {
  getLevelBadgeColors,
  radius,
  spacing,
  typography,
} from '../../src/ui/theme';

type LevelKey = NonNullable<VocabLevel>;

const JA_LEVELS: LevelKey[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
const ZH_LEVELS: LevelKey[] = [
  'HSK1',
  'HSK2',
  'HSK3',
  'HSK4',
  'HSK5',
  'HSK6',
  'HSK7-9',
];
const DE_LEVELS: LevelKey[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const LANG_FILTER_OPTIONS: Array<{ value: 'all' | Language; label: string }> = [
  { value: 'all', label: 'Mọi ngôn ngữ' },
  { value: 'ja', label: 'Tiếng Nhật' },
  { value: 'zh', label: 'Tiếng Trung' },
  { value: 'de', label: 'Tiếng Đức' },
];

export default function VocabScreen() {
  const {
    repo,
    theme,
    settings,
    dataVersion,
    bumpDataVersion,
  } = useApp();

  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | Language>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | LevelKey>('all');
  const [activePicker, setActivePicker] = useState<'lang' | 'level' | null>(
    null
  );
  const [items, setItems] = useState<VocabWithStatus[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [loading, setLoading] = useState(true);
  const [popupCtx, setPopupCtx] = useState<WordPopupContext | null>(null);

  const levelOptions = useMemo<LevelKey[]>(() => {
    if (langFilter === 'ja') return JA_LEVELS;
    if (langFilter === 'zh') return ZH_LEVELS;
    if (langFilter === 'de') return DE_LEVELS;
    return [...JA_LEVELS, ...ZH_LEVELS, ...DE_LEVELS];
  }, [langFilter]);

  const levelPickerOptions = useMemo<PickerOption<'all' | LevelKey>[]>(() => {
    return [
      { value: 'all', label: 'Mọi cấp độ' },
      ...levelOptions.map((lvl) => {
        const c = getLevelBadgeColors(theme, lvl);
        return {
          value: lvl,
          label: lvl,
          color: c.bar,
        };
      }),
    ];
  }, [levelOptions, theme]);

  const langTriggerLabel = useMemo(() => {
    if (langFilter === 'all') return 'Ngôn ngữ';
    return (
      LANG_FILTER_OPTIONS.find((o) => o.value === langFilter)?.label ??
      'Ngôn ngữ'
    );
  }, [langFilter]);

  const levelTriggerLabel = levelFilter === 'all' ? 'Cấp độ' : levelFilter;

  const loadData = useCallback(async () => {
    if (!repo) return;
    setLoading(true);
    try {
      const [list, deckList] = await Promise.all([
        repo.searchVocab({
          language: langFilter === 'all' ? undefined : langFilter,
          level: levelFilter === 'all' ? undefined : levelFilter,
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
  }, [repo, langFilter, levelFilter, search]);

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
    } else if (
      next === 'de' &&
      levelFilter !== 'all' &&
      !DE_LEVELS.includes(levelFilter)
    ) {
      setLevelFilter('all');
    }
  };

  const getScriptForLanguage = (lang: Language) => {
    if (lang === 'ja') return 'ja' as const;
    if (lang === 'de') return 'de' as const;
    return 'zh-Hans' as const;
  };

  const handleOpenVocab = (item: VocabWithStatus) => {
    setPopupCtx({
      vocabId: item.id,
      vocab: item,
      language: item.language,
      script: getScriptForLanguage(item.language),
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
    const levelColors = getLevelBadgeColors(theme, item.level);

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
            {item.reading && item.language !== 'de' ? (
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
            {item.language !== 'de' && item.han_viet ? (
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
              getScriptForLanguage(item.language),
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

        {/* Popup filter triggers */}
        <View style={styles.pickerTriggerRow}>
          <PickerTrigger
            label={langTriggerLabel}
            active={langFilter !== 'all'}
            theme={theme}
            onPress={() => setActivePicker('lang')}
          />
          <PickerTrigger
            label={levelTriggerLabel}
            active={levelFilter !== 'all'}
            theme={theme}
            onPress={() => setActivePicker('level')}
          />
          {langFilter !== 'all' || levelFilter !== 'all' ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                setLangFilter('all');
                setLevelFilter('all');
              }}
              style={[
                styles.resetFilterBtn,
                {
                  backgroundColor: theme.dangerBg,
                  borderColor: theme.danger + '40',
                },
              ]}
              accessibilityLabel="Đặt lại bộ lọc"
            >
              <Ionicons name="refresh-outline" size={14} color={theme.danger} />
            </TouchableOpacity>
          ) : null}
        </View>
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
              subtitle="Thử xóa từ khóa tìm kiếm hoặc nới rộng bộ lọc ngôn ngữ / cấp độ."
              actionLabel="Đặt lại bộ lọc"
              onAction={() => {
                setSearch('');
                setLangFilter('all');
                setLevelFilter('all');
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
        decks={decks}
        onClose={() => setPopupCtx(null)}
        onAddToDeck={handleAddToDeck}
        hasCardInDeck={
          repo
            ? (deckId, vocabId) => repo.hasCardForWord(deckId, vocabId)
            : undefined
        }
      />

      <PickerModal
        visible={activePicker === 'lang'}
        title="Chọn ngôn ngữ"
        options={LANG_FILTER_OPTIONS}
        selectedValue={langFilter}
        theme={theme}
        onSelect={(val) => handleSelectLang(val)}
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activePicker === 'level'}
        title="Chọn cấp độ"
        subtitle="JLPT (N5–N1), HSK 3.0 (HSK1–HSK7-9), CEFR (A1–C2)"
        options={levelPickerOptions}
        selectedValue={levelFilter}
        theme={theme}
        onSelect={(val) => setLevelFilter(val)}
        onClose={() => setActivePicker(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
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
  pickerTriggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  resetFilterBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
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

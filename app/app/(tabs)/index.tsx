import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Article, ScriptType } from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { LevelDistributionBar } from '../../src/ui/components/LevelDistributionBar';
import {
  formatPublishedDate,
  getScriptLabel,
  NEWSPAPER_SOURCES,
  radius,
  spacing,
  typography,
} from '../../src/ui/theme';

type ScriptFilter = 'all' | ScriptType;
type ReadStatusFilter = 'all' | 'unread' | 'read';
type PickerKind = 'script' | 'source' | 'date' | null;

interface PickerOption {
  key: string;
  label: string;
  subtitle?: string;
}

const SCRIPT_FILTERS: Array<{ key: ScriptFilter; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'ja', label: 'Tiếng Nhật' },
  { key: 'zh-Hans', label: 'Trung Giản thể' },
  { key: 'zh-Hant', label: 'Trung Phồn thể' },
];

const READ_STATUS_FILTERS: Array<{ key: ReadStatusFilter; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'unread', label: 'Chưa đọc' },
  { key: 'read', label: 'Đã đọc' },
];

function formatFullDateLabel(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function ArticlesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    repo,
    theme,
    settings,
    toggleHighlightLevel,
    syncing,
    syncMessage,
    clearSyncMessage,
    syncNow,
    dataVersion,
    bumpDataVersion,
  } = useApp();

  const [scriptFilter, setScriptFilter] = useState<ScriptFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [readStatusFilter, setReadStatusFilter] =
    useState<ReadStatusFilter>('all');
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [activePicker, setActivePicker] = useState<PickerKind>(null);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);

  const visibleSources = useMemo(() => {
    if (scriptFilter === 'all') return NEWSPAPER_SOURCES;
    return NEWSPAPER_SOURCES.filter((s) => s.script === scriptFilter);
  }, [scriptFilter]);

  const hasActiveFilter =
    scriptFilter !== 'all' ||
    sourceFilter !== 'all' ||
    dateFilter !== 'all' ||
    readStatusFilter !== 'all';

  const resetAllFilters = useCallback(() => {
    setScriptFilter('all');
    setSourceFilter('all');
    setDateFilter('all');
    setReadStatusFilter('all');
  }, []);

  const scriptTriggerLabel = useMemo(() => {
    if (scriptFilter === 'all') return 'Ngôn ngữ';
    return (
      SCRIPT_FILTERS.find((f) => f.key === scriptFilter)?.label ?? 'Ngôn ngữ'
    );
  }, [scriptFilter]);

  const sourceTriggerLabel = useMemo(() => {
    if (sourceFilter === 'all') return 'Nguồn báo';
    const found = NEWSPAPER_SOURCES.find((s) => s.id === sourceFilter);
    if (!found) return sourceFilter;
    if (found.id === 'asahi') return 'Asahi';
    if (found.id === 'jiji') return 'Jiji';
    if (found.id === 'sankei') return 'Sankei';
    return found.name;
  }, [sourceFilter]);

  const dateTriggerLabel = useMemo(() => {
    if (dateFilter === 'all') return 'Ngày';
    return formatFullDateLabel(dateFilter);
  }, [dateFilter]);

  const pickerMeta = useMemo<{
    title: string;
    selectedKey: string;
    options: PickerOption[];
  } | null>(() => {
    if (activePicker === 'script') {
      return {
        title: 'Chọn ngôn ngữ',
        selectedKey: scriptFilter,
        options: SCRIPT_FILTERS.map((f) => ({ key: f.key, label: f.label })),
      };
    }
    if (activePicker === 'source') {
      return {
        title: 'Chọn nguồn báo',
        selectedKey: sourceFilter,
        options: [
          { key: 'all', label: 'Mọi nguồn' },
          ...visibleSources.map((src) => ({
            key: src.id,
            label: src.label,
            subtitle: getScriptLabel(src.script),
          })),
        ],
      };
    }
    if (activePicker === 'date') {
      return {
        title: 'Chọn ngày xuất bản',
        selectedKey: dateFilter,
        options: [
          { key: 'all', label: 'Mọi ngày' },
          ...availableDates.map((d) => ({
            key: d,
            label: formatFullDateLabel(d),
          })),
        ],
      };
    }
    return null;
  }, [
    activePicker,
    scriptFilter,
    sourceFilter,
    dateFilter,
    visibleSources,
    availableDates,
  ]);

  useEffect(() => {
    if (!repo) return;
    let active = true;
    repo
      .getAvailableArticleDates()
      .then((dates) => {
        if (!active) return;
        setAvailableDates(dates);
      })
      .catch(() => {
        if (!active) return;
        setAvailableDates([]);
      });
    return () => {
      active = false;
    };
  }, [repo, dataVersion]);

  const loadArticles = useCallback(async () => {
    if (!repo) return;
    setLoading(true);
    try {
      const list = await repo.getArticleSummaries({
        script: scriptFilter === 'all' ? undefined : scriptFilter,
        sourceId: sourceFilter === 'all' ? undefined : sourceFilter,
        readStatus: readStatusFilter,
        date: dateFilter === 'all' ? undefined : dateFilter,
      });
      setArticles(list);
    } finally {
      setLoading(false);
    }
  }, [repo, scriptFilter, sourceFilter, readStatusFilter, dateFilter]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles, dataVersion]);

  const handleSelectScript = useCallback(
    (next: ScriptFilter) => {
      setScriptFilter(next);
      if (
        sourceFilter !== 'all' &&
        next !== 'all' &&
        !NEWSPAPER_SOURCES.some((s) => s.id === sourceFilter && s.script === next)
      ) {
        setSourceFilter('all');
      }
    },
    [sourceFilter]
  );

  const handleSelectPickerOption = useCallback(
    (key: string) => {
      if (activePicker === 'script') {
        handleSelectScript(key as ScriptFilter);
      } else if (activePicker === 'source') {
        setSourceFilter(key);
      } else if (activePicker === 'date') {
        setDateFilter(key);
      }
      setActivePicker(null);
    },
    [activePicker, handleSelectScript]
  );

  const handleRefresh = useCallback(async () => {
    await syncNow(undefined, false);
    await loadArticles();
  }, [syncNow, loadArticles]);

  const handleToggleRead = useCallback(
    async (article: Article) => {
      if (!repo) return;
      const nextRead = !article.is_read;
      const readAt = nextRead ? Date.now() : null;
      setArticles((prev) => {
        const updated = prev.map((a) =>
          a.id === article.id ? { ...a, is_read: nextRead, read_at: readAt } : a
        );
        if (readStatusFilter === 'unread' && nextRead) {
          return updated.filter((a) => a.id !== article.id);
        }
        if (readStatusFilter === 'read' && !nextRead) {
          return updated.filter((a) => a.id !== article.id);
        }
        return updated;
      });
      await repo.setArticleRead(article.id, nextRead);
      bumpDataVersion();
    },
    [repo, bumpDataVersion, readStatusFilter]
  );

  const renderArticle = ({ item }: { item: Article }) => {
    const scriptColors = theme.scripts[item.script] ?? theme.scripts.ja;
    const isRead = Boolean(item.is_read);

    return (
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() =>
          router.push({ pathname: '/article/[id]', params: { id: item.id } })
        }
        style={[
          styles.card,
          {
            backgroundColor: theme.card,
            borderColor: isRead ? theme.success + '55' : theme.borderSubtle,
            opacity: isRead ? 0.86 : 1,
          },
        ]}
      >
        {/* Top meta badges */}
        <View style={styles.cardMetaRow}>
          <View style={styles.badgesLeft}>
            <View
              style={[
                styles.sourcePill,
                { backgroundColor: theme.surfaceAlt },
              ]}
            >
              <Text style={[styles.sourceText, { color: theme.text }]}>
                {item.source_name}
              </Text>
            </View>
            <Badge
              label={getScriptLabel(item.script)}
              bg={scriptColors.bg}
              fg={scriptColors.fg}
              border={scriptColors.border}
            />
          </View>
          <View style={styles.metaRight}>
            <Text style={[styles.dateText, { color: theme.textMuted }]}>
              {formatPublishedDate(item.published_at)}
            </Text>
            <TouchableOpacity
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={(e) => {
                e.stopPropagation?.();
                void handleToggleRead(item);
              }}
              accessibilityLabel={
                isRead ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'
              }
            >
              <Ionicons
                name={isRead ? 'checkmark-circle' : 'checkmark-circle-outline'}
                size={22}
                color={isRead ? theme.success : theme.textMuted}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Title (original language only) */}
        <Text
          style={[
            styles.titleOriginal,
            { color: isRead ? theme.textSecondary : theme.text },
          ]}
        >
          {item.title}
        </Text>

        {/* Level distribution bar */}
        <LevelDistributionBar
          article={item}
          theme={theme}
          compact
          hiddenLevels={settings.hiddenHighlightLevels}
          onToggleLevel={(lvl) => void toggleHighlightLevel(lvl)}
        />

        {/* Footer info */}
        <View style={styles.cardFooter}>
          <Text style={[styles.footerMeta, { color: theme.textMuted }]}>
            {item.paragraph_count ?? item.paragraphs.length} đoạn văn
          </Text>
          <View style={styles.readMoreRow}>
            <Text
              style={[
                styles.readMoreText,
                { color: isRead ? theme.success : theme.primary },
              ]}
            >
              {isRead ? 'Đã đọc · Đọc lại' : 'Đọc ngay'}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={isRead ? theme.success : theme.primary}
            />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Top sync action bar */}
      <View
        style={[
          styles.headerActionBar,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
          },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={syncing}
          onPress={handleRefresh}
          style={[
            styles.syncBtn,
            {
              backgroundColor: theme.primaryMuted,
              borderColor: theme.primary + '40',
            },
          ]}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <Ionicons
              name="cloud-download-outline"
              size={17}
              color={theme.primary}
            />
          )}
          <Text style={[styles.syncBtnText, { color: theme.primary }]}>
            {syncing ? 'Đang cập nhật báo mới...' : 'Cập nhật báo mới'}
          </Text>
        </TouchableOpacity>

        {/* Row 1: 3 compact dropdown triggers */}
        <View style={styles.dropdownRow}>
          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => setActivePicker('script')}
            style={[
              styles.dropdownTrigger,
              {
                backgroundColor:
                  scriptFilter !== 'all'
                    ? theme.primaryMuted
                    : theme.surfaceAlt,
                borderColor:
                  scriptFilter !== 'all' ? theme.primary : theme.borderSubtle,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.dropdownTriggerText,
                {
                  color:
                    scriptFilter !== 'all'
                      ? theme.primary
                      : theme.textSecondary,
                },
              ]}
            >
              {scriptTriggerLabel}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={
                scriptFilter !== 'all' ? theme.primary : theme.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => setActivePicker('source')}
            style={[
              styles.dropdownTrigger,
              {
                backgroundColor:
                  sourceFilter !== 'all'
                    ? theme.primaryMuted
                    : theme.surfaceAlt,
                borderColor:
                  sourceFilter !== 'all' ? theme.primary : theme.borderSubtle,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.dropdownTriggerText,
                {
                  color:
                    sourceFilter !== 'all'
                      ? theme.primary
                      : theme.textSecondary,
                },
              ]}
            >
              {sourceTriggerLabel}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={
                sourceFilter !== 'all' ? theme.primary : theme.textMuted
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => setActivePicker('date')}
            style={[
              styles.dropdownTrigger,
              {
                backgroundColor:
                  dateFilter !== 'all' ? theme.primaryMuted : theme.surfaceAlt,
                borderColor:
                  dateFilter !== 'all' ? theme.primary : theme.borderSubtle,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.dropdownTriggerText,
                {
                  color:
                    dateFilter !== 'all' ? theme.primary : theme.textSecondary,
                },
              ]}
            >
              {dateTriggerLabel}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={dateFilter !== 'all' ? theme.primary : theme.textMuted}
            />
          </TouchableOpacity>
        </View>

        {/* Row 2: 3-way read-status segmented control + conditional reset */}
        <View style={styles.segmentedRow}>
          <View
            style={[
              styles.segmentedControl,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            {READ_STATUS_FILTERS.map((f) => {
              const active = readStatusFilter === f.key;
              return (
                <TouchableOpacity
                  key={`read-${f.key}`}
                  activeOpacity={0.78}
                  onPress={() => setReadStatusFilter(f.key)}
                  style={[
                    styles.segmentedItem,
                    active && {
                      backgroundColor: theme.card,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentedItemText,
                      {
                        color: active ? theme.primary : theme.textSecondary,
                        fontWeight: active ? '700' : '600',
                      },
                    ]}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {hasActiveFilter ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={resetAllFilters}
              style={[
                styles.resetBtn,
                {
                  backgroundColor: theme.dangerBg,
                  borderColor: theme.danger + '40',
                },
              ]}
              accessibilityLabel="Đặt lại tất cả bộ lọc"
            >
              <Ionicons
                name="refresh-outline"
                size={13}
                color={theme.danger}
              />
              <Text style={[styles.resetBtnText, { color: theme.danger }]}>
                Đặt lại
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Sync message banner */}
      {syncMessage ? (
        <View
          style={[
            styles.syncBanner,
            {
              backgroundColor: syncMessage.startsWith('Lỗi')
                ? theme.dangerBg
                : theme.infoBg,
              borderBottomColor: theme.borderSubtle,
            },
          ]}
        >
          <Text
            style={[
              styles.syncBannerText,
              {
                color: syncMessage.startsWith('Lỗi')
                  ? theme.danger
                  : theme.info,
              },
            ]}
          >
            {syncMessage}
          </Text>
          <TouchableOpacity onPress={clearSyncMessage} hitSlop={8}>
            <Ionicons name="close" size={18} color={theme.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Articles list */}
      {loading && articles.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={articles}
          keyExtractor={(item) => item.id}
          renderItem={renderArticle}
          contentContainerStyle={[
            styles.listContent,
            articles.length === 0 && styles.emptyList,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={syncing}
              onRefresh={handleRefresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
          ListEmptyComponent={
            <EmptyState
              theme={theme}
              icon="newspaper-outline"
              title="Chưa có bài báo phù hợp"
              subtitle="Hãy thử đổi bộ lọc nguồn báo hoặc nhấn Cập nhật báo mới để đồng bộ nội dung offline."
              actionLabel="Xóa bộ lọc"
              onAction={resetAllFilters}
            />
          }
        />
      )}

      {/* Shared Picker Bottom-Sheet Modal */}
      <Modal
        visible={pickerMeta !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActivePicker(null)}
      >
        <View style={styles.pickerOverlay}>
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: theme.backdrop },
            ]}
            onPress={() => setActivePicker(null)}
          />
          {pickerMeta ? (
            <View
              style={[
                styles.pickerSheet,
                {
                  backgroundColor: theme.surfaceElevated,
                  borderColor: theme.border,
                  paddingBottom: Math.max(
                    spacing.lg,
                    insets.bottom + spacing.sm
                  ),
                },
              ]}
            >
              <View
                style={[
                  styles.pickerHandle,
                  { backgroundColor: theme.border },
                ]}
              />
              <View
                style={[
                  styles.pickerHeader,
                  { borderBottomColor: theme.divider },
                ]}
              >
                <Text style={[styles.pickerTitle, { color: theme.text }]}>
                  {pickerMeta.title}
                </Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setActivePicker(null)}
                  hitSlop={8}
                  accessibilityLabel="Đóng"
                >
                  <Ionicons
                    name="close"
                    size={22}
                    color={theme.textSecondary}
                  />
                </TouchableOpacity>
              </View>
              <FlatList
                data={pickerMeta.options}
                keyExtractor={(opt) => opt.key}
                style={styles.pickerList}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item: opt }) => {
                  const selected = opt.key === pickerMeta.selectedKey;
                  return (
                    <TouchableOpacity
                      activeOpacity={0.72}
                      onPress={() => handleSelectPickerOption(opt.key)}
                      style={[
                        styles.pickerOption,
                        {
                          backgroundColor: selected
                            ? theme.primaryMuted
                            : 'transparent',
                          borderBottomColor: theme.borderSubtle,
                        },
                      ]}
                    >
                      <View style={styles.pickerOptionTextWrap}>
                        <Text
                          style={[
                            styles.pickerOptionLabel,
                            {
                              color: selected ? theme.primary : theme.text,
                              fontWeight: selected ? '700' : '500',
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {opt.subtitle ? (
                          <Text
                            style={[
                              styles.pickerOptionSubtitle,
                              { color: theme.textMuted },
                            ]}
                          >
                            {opt.subtitle}
                          </Text>
                        ) : null}
                      </View>
                      {selected ? (
                        <Ionicons
                          name="checkmark"
                          size={20}
                          color={theme.primary}
                        />
                      ) : null}
                    </TouchableOpacity>
                  );
                }}
              />
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerActionBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm + 2,
    gap: spacing.sm,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 1,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  syncBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.lg,
  },
  dropdownTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    minWidth: 0,
  },
  dropdownTriggerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  segmentedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  segmentedControl: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentedItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  segmentedItemText: {
    fontSize: 12,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  resetBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pickerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    maxHeight: '60%',
  },
  pickerHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.xs,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  pickerList: {
    flexGrow: 0,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
  },
  pickerOptionTextWrap: {
    flex: 1,
    gap: 2,
  },
  pickerOptionLabel: {
    fontSize: 15,
  },
  pickerOptionSubtitle: {
    fontSize: 12,
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  syncBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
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
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  badgesLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  sourcePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.xs,
  },
  sourceText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  dateText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  metaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  titleOriginal: {
    ...typography.cardTitle,
    marginTop: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    paddingTop: spacing.xs,
  },
  footerMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  readMoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  readMoreText: {
    fontSize: 13,
    fontWeight: '700',
  },
});

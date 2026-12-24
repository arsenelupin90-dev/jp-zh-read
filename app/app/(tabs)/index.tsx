import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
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

function formatDateChipLabel(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export default function ArticlesScreen() {
  const router = useRouter();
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
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);

  const visibleSources = useMemo(() => {
    if (scriptFilter === 'all') return NEWSPAPER_SOURCES;
    return NEWSPAPER_SOURCES.filter((s) => s.script === scriptFilter);
  }, [scriptFilter]);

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

  const handleSelectScript = (next: ScriptFilter) => {
    setScriptFilter(next);
    if (
      sourceFilter !== 'all' &&
      next !== 'all' &&
      !NEWSPAPER_SOURCES.some((s) => s.id === sourceFilter && s.script === next)
    ) {
      setSourceFilter('all');
    }
  };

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
            {item.paragraphs.length} đoạn văn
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

        {/* Script filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {SCRIPT_FILTERS.map((f) => {
            const active = scriptFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                activeOpacity={0.75}
                onPress={() => handleSelectScript(f.key)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? theme.primary : theme.surfaceAlt,
                    borderColor: active ? theme.primary : theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? theme.primaryText : theme.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Source filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sourceRow}
        >
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setSourceFilter('all')}
            style={[
              styles.sourceChip,
              {
                backgroundColor:
                  sourceFilter === 'all' ? theme.primaryMuted : 'transparent',
                borderColor:
                  sourceFilter === 'all' ? theme.primary : theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.sourceChipText,
                {
                  color:
                    sourceFilter === 'all'
                      ? theme.primary
                      : theme.textSecondary,
                },
              ]}
            >
              Mọi nguồn báo
            </Text>
          </TouchableOpacity>

          {visibleSources.map((src) => {
            const active = sourceFilter === src.id;
            return (
              <TouchableOpacity
                key={src.id}
                activeOpacity={0.75}
                onPress={() => setSourceFilter(src.id)}
                style={[
                  styles.sourceChip,
                  {
                    backgroundColor: active ? theme.primaryMuted : 'transparent',
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sourceChipText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {src.id === 'asahi'
                    ? 'Asahi (朝日)'
                    : src.id === 'jiji'
                    ? 'Jiji (時事)'
                    : src.id === 'sankei'
                    ? 'Sankei (産経)'
                    : src.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Read status & date filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sourceRow}
        >
          {READ_STATUS_FILTERS.map((f) => {
            const active = readStatusFilter === f.key;
            return (
              <TouchableOpacity
                key={`read-${f.key}`}
                activeOpacity={0.75}
                onPress={() => setReadStatusFilter(f.key)}
                style={[
                  styles.sourceChip,
                  {
                    backgroundColor: active
                      ? theme.primaryMuted
                      : 'transparent',
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sourceChipText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}

          {availableDates.length > 0 ? (
            <View
              style={[
                styles.chipDivider,
                { backgroundColor: theme.border },
              ]}
            />
          ) : null}

          {availableDates.length > 0 ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setDateFilter('all')}
              style={[
                styles.sourceChip,
                {
                  backgroundColor:
                    dateFilter === 'all' ? theme.primaryMuted : 'transparent',
                  borderColor:
                    dateFilter === 'all' ? theme.primary : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.sourceChipText,
                  {
                    color:
                      dateFilter === 'all'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                ]}
              >
                Mọi ngày
              </Text>
            </TouchableOpacity>
          ) : null}

          {availableDates.map((d) => {
            const active = dateFilter === d;
            return (
              <TouchableOpacity
                key={`date-${d}`}
                activeOpacity={0.75}
                onPress={() => setDateFilter(d)}
                style={[
                  styles.sourceChip,
                  {
                    backgroundColor: active
                      ? theme.primaryMuted
                      : 'transparent',
                    borderColor: active ? theme.primary : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sourceChipText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {formatDateChipLabel(d)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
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
              onAction={() => {
                setScriptFilter('all');
                setSourceFilter('all');
                setReadStatusFilter('all');
                setDateFilter('all');
              }}
            />
          }
        />
      )}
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
  chipRow: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  filterChip: {
    paddingHorizontal: spacing.md + 2,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  sourceRow: {
    paddingHorizontal: spacing.lg,
    gap: 6,
  },
  sourceChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sourceChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  chipDivider: {
    width: 1,
    height: 16,
    alignSelf: 'center',
    marginHorizontal: 2,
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

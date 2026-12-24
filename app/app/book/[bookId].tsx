import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Article, BookWithProgress } from '../../src/core';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { getScriptLabel, radius, spacing } from '../../src/ui/theme';

const ChapterSeparator = () => <View style={{ height: spacing.sm }} />;

export default function BookTocScreen() {
  const { bookId } = useLocalSearchParams<{ bookId: string }>();
  const router = useRouter();
  const { repo, theme, dataVersion } = useApp();

  const [book, setBook] = useState<BookWithProgress | null>(null);
  const [chapters, setChapters] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!repo || !bookId) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const [bookRow, chapterRows] = await Promise.all([
        repo.getBookById(String(bookId)),
        repo.getBookChapterSummaries(String(bookId)),
      ]);
      setBook(bookRow);
      setChapters(chapterRows);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [repo, bookId]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Mục lục sách' }} />
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Mục lục sách' }} />
        <EmptyState
          theme={theme}
          icon="alert-circle-outline"
          title="Không thể mở mục lục"
          subtitle={loadError}
        />
      </View>
    );
  }

  if (!book) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Mục lục sách' }} />
        <EmptyState
          theme={theme}
          icon="book-outline"
          title="Không tìm thấy sách"
          subtitle="Cuốn sách này có thể đã bị xóa khỏi bộ nhớ offline."
        />
      </View>
    );
  }

  const total = Math.max(chapters.length, book.chapter_count, 1);
  const resumeIdx = book.last_chapter_id
    ? chapters.findIndex((c) => c.id === book.last_chapter_id)
    : -1;
  const resumeChapter =
    (resumeIdx >= 0 ? chapters[resumeIdx] : null) ?? chapters[0] ?? null;
  const currentChapterNum = book.last_chapter_id
    ? (book.last_chapter_index ?? (resumeIdx >= 0 ? resumeIdx + 1 : null))
    : null;
  const pct = currentChapterNum
    ? Math.min(100, Math.round((currentChapterNum / total) * 100))
    : 0;
  const scriptColors = theme.scripts[book.script] ?? theme.scripts.ja;

  const headerCard = (
    <View
      style={[
        styles.headerCard,
        { backgroundColor: theme.card, borderColor: theme.borderSubtle },
      ]}
    >
      <View style={styles.badgeRow}>
        <Badge
          label={getScriptLabel(book.script)}
          bg={scriptColors.bg}
          fg={scriptColors.fg}
          border={scriptColors.border}
        />
        <Badge
          label={`${chapters.length} chương`}
          bg={theme.surfaceAlt}
          fg={theme.textSecondary}
        />
      </View>

      <Text style={[styles.title, { color: theme.text }]}>{book.title}</Text>
      {book.author ? (
        <Text style={[styles.author, { color: theme.textSecondary }]}>
          {book.author}
        </Text>
      ) : null}
      {book.description ? (
        <Text style={[styles.description, { color: theme.textMuted }]}>
          {book.description}
        </Text>
      ) : null}

      <View style={styles.progressWrap}>
        <View
          style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}
        >
          <View
            style={[
              styles.progressFill,
              { width: `${pct}%`, backgroundColor: theme.primary },
            ]}
          />
        </View>
        <Text style={[styles.progressLabel, { color: theme.textMuted }]}>
          {currentChapterNum
            ? `Đang ở Chương ${currentChapterNum}/${chapters.length} (${pct}%)`
            : 'Chưa bắt đầu đọc'}
        </Text>
      </View>

      {resumeChapter ? (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => router.push(`/article/${resumeChapter.id}`)}
          style={[styles.resumeBtn, { backgroundColor: theme.primary }]}
        >
          <Ionicons name="book-outline" size={18} color={theme.primaryText} />
          <Text style={[styles.resumeBtnText, { color: theme.primaryText }]}>
            {book.last_chapter_id
              ? `Đọc tiếp Chương ${resumeChapter.chapter_index ?? 1}`
              : `Bắt đầu đọc Chương ${resumeChapter.chapter_index ?? 1}`}
          </Text>
        </TouchableOpacity>
      ) : null}

      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
        DANH SÁCH CHƯƠNG
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <JsStack.Screen options={{ title: book.title }} />
      <FlatList
        data={chapters}
        keyExtractor={(ch) => ch.id}
        ListHeaderComponent={headerCard}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={ChapterSeparator}
        renderItem={({ item, index }) => {
          const isCurrent = item.id === book.last_chapter_id;
          const chapterNum = item.chapter_index ?? index + 1;
          return (
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={() => router.push(`/article/${item.id}`)}
              style={[
                styles.chapterRow,
                {
                  backgroundColor: isCurrent
                    ? theme.primaryMuted
                    : theme.card,
                  borderColor: isCurrent
                    ? theme.primary + '55'
                    : theme.borderSubtle,
                },
              ]}
            >
              <View
                style={[
                  styles.chapterIndexPill,
                  {
                    backgroundColor: isCurrent
                      ? theme.primary
                      : theme.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chapterIndexText,
                    {
                      color: isCurrent
                        ? theme.primaryText
                        : theme.textSecondary,
                    },
                  ]}
                >
                  {chapterNum}
                </Text>
              </View>

              <View style={styles.chapterInfo}>
                <Text
                  numberOfLines={2}
                  style={[styles.chapterTitle, { color: theme.text }]}
                >
                  {item.title}
                </Text>
                {item.title_vi ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.chapterTitleVi,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {item.title_vi}
                  </Text>
                ) : null}
                {isCurrent ? (
                  <Text style={[styles.currentLabel, { color: theme.primary }]}>
                    Đang đọc dở
                  </Text>
                ) : null}
              </View>

              <Ionicons
                name="chevron-forward"
                size={20}
                color={theme.textMuted}
              />
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            theme={theme}
            icon="document-text-outline"
            title="Chưa có chương nào"
            subtitle="Hãy nhập lại gói sách có đầy đủ chương để bắt đầu đọc."
          />
        }
      />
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
  listContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  headerCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.xs + 2,
    marginBottom: spacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  title: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: '700',
  },
  author: {
    fontSize: 14,
    fontWeight: '500',
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
  },
  progressWrap: {
    marginTop: spacing.xs,
    gap: 4,
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  resumeBtn: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  resumeBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginTop: spacing.md,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chapterIndexPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterIndexText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  chapterInfo: {
    flex: 1,
    gap: 2,
  },
  chapterTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  chapterTitleVi: {
    fontSize: 12.5,
  },
  currentLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 1,
  },
});

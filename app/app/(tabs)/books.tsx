import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  BooksManifestEntry,
  BookWithProgress,
  downloadAndImportBookFromServer,
  fetchBooksManifest,
  Language,
  pickAndImportLocalBook,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import {
  PickerModal,
  PickerOption,
  PickerTrigger,
} from '../../src/ui/components/PickerModal';
import { getScriptLabel, radius, spacing } from '../../src/ui/theme';

type LangFilter = 'all' | Language;

const BOOK_LANG_OPTIONS: PickerOption<LangFilter>[] = [
  { value: 'all', label: 'Tất cả ngôn ngữ' },
  { value: 'ja', label: 'Tiếng Nhật' },
  { value: 'zh', label: 'Tiếng Trung' },
  { value: 'de', label: 'Tiếng Đức' },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function BooksScreen() {
  const router = useRouter();
  const { repo, theme, settings, updateSettings, dataVersion, bumpDataVersion } =
    useApp();

  const [books, setBooks] = useState<BookWithProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [langFilter, setLangFilter] = useState<LangFilter>('all');
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [importingLocal, setImportingLocal] = useState(false);

  // Wi-Fi PC modal state
  const [wifiModalOpen, setWifiModalOpen] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(settings.bookServerUrl);
  const [connecting, setConnecting] = useState(false);
  const [wifiError, setWifiError] = useState<string | null>(null);
  const [remoteBooks, setRemoteBooks] = useState<BooksManifestEntry[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    setServerUrlDraft(settings.bookServerUrl);
  }, [settings.bookServerUrl]);

  const loadBooks = useCallback(async () => {
    if (!repo) return;
    try {
      const list = await repo.getBooksWithProgress(
        langFilter === 'all' ? undefined : langFilter
      );
      setBooks(list);
    } finally {
      setLoading(false);
    }
  }, [repo, langFilter]);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void loadBooks();
    }, [loadBooks])
  );

  const handleImportLocal = async () => {
    if (!repo || importingLocal) return;
    setImportingLocal(true);
    try {
      const res = await pickAndImportLocalBook(repo);
      if (!res) return;
      if (res.ok) {
        bumpDataVersion();
        await loadBooks();
        Alert.alert(
          'Nhập sách thành công',
          `Đã nhập "${res.title ?? 'Sách'}" (${res.chaptersAdded} chương, ${res.vocabAdded} từ vựng).`
        );
      } else {
        Alert.alert('Không thể nhập sách', res.error ?? 'File không hợp lệ.');
      }
    } catch (err) {
      Alert.alert(
        'Lỗi nhập file',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setImportingLocal(false);
    }
  };

  const handleConnectWifi = async () => {
    const rawUrl = serverUrlDraft.trim();
    if (!rawUrl) {
      setWifiError('Vui lòng nhập địa chỉ PC (ví dụ: 192.168.1.10:8765).');
      return;
    }
    setConnecting(true);
    setWifiError(null);
    setRemoteBooks([]);
    try {
      await updateSettings({ bookServerUrl: rawUrl });
      const manifest = await fetchBooksManifest(rawUrl);
      setRemoteBooks(manifest.books);
      if (manifest.books.length === 0) {
        setWifiError('Máy chủ đã kết nối nhưng chưa có sách nào trong thư mục.');
      }
    } catch (err) {
      setWifiError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleDownloadRemoteBook = async (entry: BooksManifestEntry) => {
    if (!repo || downloadingId) return;
    setDownloadingId(entry.id);
    setWifiError(null);
    try {
      const res = await downloadAndImportBookFromServer(
        repo,
        serverUrlDraft.trim(),
        entry
      );
      if (res.ok) {
        bumpDataVersion();
        await loadBooks();
        Alert.alert(
          'Đã tải xong',
          `Đã lưu "${res.title ?? entry.title}" (${res.chaptersAdded} chương) offline trên máy.`
        );
      } else {
        setWifiError(res.error ?? 'Tải sách thất bại.');
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteBook = (book: BookWithProgress) => {
    Alert.alert(
      'Xóa sách khỏi máy?',
      `Xóa "${book.title}" và toàn bộ ${book.imported_chapter_count} chương? Từ vựng và Flashcards đã tạo vẫn được giữ lại.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => {
            if (!repo) return;
            void repo.deleteBook(book.id).then(() => {
              bumpDataVersion();
              void loadBooks();
            });
          },
        },
      ]
    );
  };

  const handleContinueReading = async (book: BookWithProgress) => {
    if (book.last_chapter_id) {
      router.push(`/article/${book.last_chapter_id}`);
      return;
    }
    if (!repo) return;
    const chapters = await repo.getBookChapterSummaries(book.id);
    if (chapters.length > 0) {
      router.push(`/article/${chapters[0].id}`);
    } else {
      router.push(`/book/${book.id}` as Parameters<typeof router.push>[0]);
    }
  };

  const renderBookCard = ({ item: book }: { item: BookWithProgress }) => {
    const total = Math.max(book.chapter_count, book.imported_chapter_count, 1);
    const curChapter = book.last_chapter_index;
    const pct = curChapter
      ? Math.min(100, Math.round((curChapter / total) * 100))
      : 0;
    const scriptColors = theme.scripts[book.script] ?? theme.scripts.ja;
    const continueLabel = book.last_chapter_index
      ? `Đọc tiếp Chương ${book.last_chapter_index}`
      : book.last_chapter_id
        ? 'Đọc tiếp'
        : 'Bắt đầu đọc';

    return (
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={() => router.push(`/book/${book.id}` as Parameters<typeof router.push>[0])}
        style={[
          styles.bookCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.cardTopRow}>
          <View style={styles.badgeGroup}>
            <Badge
              label={getScriptLabel(book.script)}
              bg={scriptColors.bg}
              fg={scriptColors.fg}
              border={scriptColors.border}
            />
            <Badge
              label={`${book.imported_chapter_count} chương`}
              bg={theme.surfaceAlt}
              fg={theme.textSecondary}
            />
          </View>
          <TouchableOpacity
            hitSlop={10}
            onPress={() => handleDeleteBook(book)}
            accessibilityLabel="Xóa sách"
          >
            <Ionicons name="trash-outline" size={18} color={theme.textMuted} />
          </TouchableOpacity>
        </View>

        <Text style={[styles.bookTitle, { color: theme.text }]}>
          {book.title}
        </Text>
        {book.author ? (
          <Text style={[styles.bookAuthor, { color: theme.textSecondary }]}>
            {book.author}
          </Text>
        ) : null}
        {book.description ? (
          <Text
            numberOfLines={2}
            style={[styles.bookDesc, { color: theme.textMuted }]}
          >
            {book.description}
          </Text>
        ) : null}

        {/* Progress Bar */}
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
          <Text style={[styles.progressText, { color: theme.textMuted }]}>
            {curChapter
              ? `Đang đọc Chương ${curChapter}/${total} (${pct}%)`
              : 'Chưa bắt đầu đọc'}
          </Text>
        </View>

        <View style={styles.cardFooter}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => void handleContinueReading(book)}
            style={[styles.continueBtn, { backgroundColor: theme.primary }]}
          >
            <Ionicons
              name="book-outline"
              size={16}
              color={theme.primaryText}
            />
            <Text style={[styles.continueBtnText, { color: theme.primaryText }]}>
              {continueLabel}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => router.push(`/book/${book.id}` as Parameters<typeof router.push>[0])}
            style={[
              styles.tocBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.tocBtnText, { color: theme.text }]}>
              Mục lục
            </Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Action Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
          },
        ]}
      >
        <View style={styles.actionRow}>
          <TouchableOpacity
            activeOpacity={0.82}
            disabled={importingLocal}
            onPress={() => void handleImportLocal()}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.primaryMuted,
                borderColor: theme.primary + '44',
              },
            ]}
          >
            {importingLocal ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <Ionicons
                name="folder-open-outline"
                size={17}
                color={theme.primary}
              />
            )}
            <Text
              numberOfLines={1}
              style={[styles.actionBtnText, { color: theme.primary }]}
            >
              Nhập file (.json.gz)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => {
              setWifiError(null);
              setWifiModalOpen(true);
            }}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <Ionicons name="wifi-outline" size={17} color={theme.text} />
            <Text
              numberOfLines={1}
              style={[styles.actionBtnText, { color: theme.text }]}
            >
              Tải từ Wi-Fi PC
            </Text>
          </TouchableOpacity>
        </View>

        {/* Language filter popup trigger */}
        <View style={styles.filterRow}>
          <PickerTrigger
            label={
              langFilter === 'all'
                ? 'Lọc theo ngôn ngữ: Tất cả'
                : (BOOK_LANG_OPTIONS.find((o) => o.value === langFilter)
                    ?.label ?? 'Ngôn ngữ')
            }
            active={langFilter !== 'all'}
            icon="globe-outline"
            theme={theme}
            onPress={() => setLangPickerOpen(true)}
          />
          {langFilter !== 'all' ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setLangFilter('all')}
              style={[
                styles.resetLangBtn,
                {
                  backgroundColor: theme.dangerBg,
                  borderColor: theme.danger + '40',
                },
              ]}
              accessibilityLabel="Đặt lại ngôn ngữ"
            >
              <Ionicons name="refresh-outline" size={14} color={theme.danger} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={books}
          keyExtractor={(item) => item.id}
          renderItem={renderBookCard}
          contentContainerStyle={[
            styles.listContent,
            books.length === 0 && styles.emptyListContent,
          ]}
          ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
          ListEmptyComponent={
            <EmptyState
              theme={theme}
              icon="library-outline"
              title="Chưa có sách hoặc tiểu thuyết"
              subtitle="Nhấn 'Nhập file (.json.gz)' để chép trực tiếp từ máy, hoặc 'Tải từ Wi-Fi PC' để đồng bộ sách đã xử lý từ máy tính cùng mạng Wi-Fi."
            />
          }
        />
      )}

      {/* Wi-Fi PC Import Modal */}
      <Modal
        visible={wifiModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setWifiModalOpen(false)}
      >
        <View style={[styles.backdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={styles.dismissArea}
            onPress={() => setWifiModalOpen(false)}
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
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="wifi" size={20} color={theme.primary} />
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Tải sách từ Wi-Fi PC
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setWifiModalOpen(false)}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalHint, { color: theme.textMuted }]}>
              Nhập địa chỉ IP máy chủ sách trên PC cùng mạng Wi-Fi (ví dụ:
              192.168.1.10:8765).
            </Text>

            <View style={styles.urlRow}>
              <TextInput
                value={serverUrlDraft}
                onChangeText={setServerUrlDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="192.168.1.10:8765"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.urlInput,
                  {
                    backgroundColor: theme.surfaceAlt,
                    color: theme.text,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              />
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={connecting}
                onPress={() => void handleConnectWifi()}
                style={[
                  styles.connectBtn,
                  { backgroundColor: theme.primary },
                ]}
              >
                {connecting ? (
                  <ActivityIndicator size="small" color={theme.primaryText} />
                ) : (
                  <Text
                    style={{
                      color: theme.primaryText,
                      fontWeight: '700',
                      fontSize: 13.5,
                    }}
                  >
                    Kết nối
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            {wifiError ? (
              <View
                style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={17}
                  color={theme.danger}
                />
                <Text style={[styles.errorText, { color: theme.danger }]}>
                  {wifiError}
                </Text>
              </View>
            ) : null}

            <FlatList
              data={remoteBooks}
              keyExtractor={(b) => b.id}
              style={styles.remoteList}
              contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.md }}
              renderItem={({ item }) => {
                const isDownloading = downloadingId === item.id;
                const alreadyInstalled = books.some((b) => b.id === item.id);
                const sizeLabel = formatBytes(item.size_bytes);
                return (
                  <View
                    style={[
                      styles.remoteItem,
                      {
                        backgroundColor: theme.surface,
                        borderColor: theme.borderSubtle,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.remoteTitle, { color: theme.text }]}
                      >
                        {item.title}
                      </Text>
                      <Text style={[styles.remoteMeta, { color: theme.textMuted }]}>
                        {item.author ? `${item.author} · ` : ''}
                        {item.chapter_count} chương
                        {sizeLabel ? ` · ${sizeLabel}` : ''}
                      </Text>
                    </View>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      disabled={Boolean(downloadingId)}
                      onPress={() => void handleDownloadRemoteBook(item)}
                      style={[
                        styles.downloadBtn,
                        {
                          backgroundColor: alreadyInstalled
                            ? theme.surfaceAlt
                            : theme.primary,
                        },
                      ]}
                    >
                      {isDownloading ? (
                        <ActivityIndicator
                          size="small"
                          color={
                            alreadyInstalled
                              ? theme.primary
                              : theme.primaryText
                          }
                        />
                      ) : (
                        <Text
                          style={{
                            color: alreadyInstalled
                              ? theme.text
                              : theme.primaryText,
                            fontWeight: '700',
                            fontSize: 12.5,
                          }}
                        >
                          {alreadyInstalled ? 'Cập nhật' : 'Tải về'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              }}
              ListEmptyComponent={
                !connecting && !wifiError ? (
                  <Text
                    style={[styles.remoteEmpty, { color: theme.textMuted }]}
                  >
                    Nhấn "Kết nối" để xem danh sách sách có sẵn trên PC.
                  </Text>
                ) : null
              }
            />
          </View>
        </View>
      </Modal>

      <PickerModal
        visible={langPickerOpen}
        title="Chọn ngôn ngữ sách"
        options={BOOK_LANG_OPTIONS}
        selectedValue={langFilter}
        theme={theme}
        onSelect={(val) => setLangFilter(val)}
        onClose={() => setLangPickerOpen(false)}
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
  topBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm + 2,
    gap: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionRow: {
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
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  resetLangBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  bookCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.xs + 2,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bookTitle: {
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '700',
  },
  bookAuthor: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  bookDesc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  progressWrap: {
    marginTop: spacing.xs,
    gap: 4,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs + 2,
  },
  continueBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
  },
  continueBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  tocBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tocBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  modalSheet: {
    maxHeight: '80%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalHint: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  urlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  urlInput: {
    flex: 1,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 14,
  },
  connectBtn: {
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 82,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm + 2,
    borderRadius: radius.sm,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
  },
  remoteList: {
    maxHeight: 280,
  },
  remoteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  remoteTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  remoteMeta: {
    fontSize: 12,
  },
  downloadBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remoteEmpty: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: spacing.lg,
    fontStyle: 'italic',
  },
});

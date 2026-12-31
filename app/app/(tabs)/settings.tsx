import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_STUDY_SWIPE_CONFIG,
  DEFAULT_STUDY_TAP_CONFIG,
  GEMINI_MODEL_OPTIONS,
  resolveGeminiKeyList,
  type Deck,
  type GeminiApiKeyEntry,
  type StorageStats,
  type StudySwipeAction,
  type StudySwipeConfig,
  type StudyTapConfig,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import {
  PickerModal,
  PickerOption,
  PickerRow,
} from '../../src/ui/components/PickerModal';
import {
  formatPublishedDate,
  radius,
  spacing,
  TTS_SPEEDS,
  typography,
} from '../../src/ui/theme';

function maskApiKey(raw: string): string {
  const k = raw.trim();
  if (k.length <= 8) return '••••••••';
  return `${k.slice(0, 4)}...${k.slice(-4)}`;
}

type SettingsPickerKind =
  | null
  | 'ttsSpeed'
  | 'deckJa'
  | 'deckZh'
  | 'deckDe'
  | 'geminiModel';

export default function SettingsScreen() {
  const {
    repo,
    theme,
    settings,
    syncing,
    syncMessage,
    clearSyncMessage,
    updateSettings,
    syncNow,
    importLocalPack,
    dataVersion,
  } = useApp();

  const [feedUrlDraft, setFeedUrlDraft] = useState(settings.feedUrl);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyDraft, setNewKeyDraft] = useState('');
  const [showNewKey, setShowNewKey] = useState(false);
  const [revealedKeyIds, setRevealedKeyIds] = useState<Record<string, boolean>>({});
  const [savedKeyNotice, setSavedKeyNotice] = useState(false);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [savedUrlNotice, setSavedUrlNotice] = useState(false);
  const [activePicker, setActivePicker] = useState<SettingsPickerKind>(null);
  const [editingSwipeKey, setEditingSwipeKey] = useState<
    Exclude<keyof StudySwipeConfig, 'enabled'> | null
  >(null);
  const [editingTapKey, setEditingTapKey] = useState<
    'backTapLeft' | 'backTapCenter' | 'backTapRight' | null
  >(null);

  const savedGeminiKeys = useMemo<GeminiApiKeyEntry[]>(
    () => resolveGeminiKeyList(settings),
    [settings]
  );

  const deckPickerOptions = useMemo<PickerOption<string>[]>(() => {
    return [
      { value: 'ask', label: 'Tự chọn mỗi lần' },
      ...decks.map((d) => ({
        value: d.id,
        label: d.name,
        description: d.description || undefined,
      })),
    ];
  }, [decks]);

  const ttsSpeedOptions = useMemo<PickerOption<string>[]>(
    () =>
      TTS_SPEEDS.map((spd) => ({
        value: String(spd),
        label: `${spd}x`,
        description:
          spd === 1.0
            ? 'Tốc độ chuẩn'
            : spd < 1.0
              ? 'Chậm hơn để nghe rõ'
              : 'Nhanh hơn để luyện phản xạ',
      })),
    []
  );

  const geminiModelOptions = useMemo<PickerOption<string>[]>(
    () =>
      GEMINI_MODEL_OPTIONS.map((m) => ({
        value: m,
        label: m === 'auto' ? 'Tự động (Khuyên dùng)' : m,
        description:
          m === 'auto'
            ? 'Tự chọn model khả dụng tốt nhất cho key'
            : undefined,
      })),
    []
  );

  const getDeckLabel = (deckId: string | undefined) => {
    if (!deckId || deckId === 'ask') return 'Tự chọn mỗi lần';
    return decks.find((d) => d.id === deckId)?.name ?? 'Tự chọn mỗi lần';
  };

  const SWIPE_ACTION_LABELS: Record<StudySwipeAction, string> = {
    none: 'Tắt',
    reveal: 'Lật đáp án',
    again: 'Lại (Again)',
    hard: 'Khó (Hard)',
    good: 'Tốt (Good)',
    easy: 'Dễ (Easy)',
    speak: 'Đọc phát âm',
  };

  const FRONT_SWIPE_ACTIONS: StudySwipeAction[] = ['reveal', 'speak', 'none'];
  const BACK_SWIPE_ACTIONS: StudySwipeAction[] = [
    'again',
    'hard',
    'good',
    'easy',
    'speak',
    'none',
  ];

  const SWIPE_FIELDS: Array<{
    key: Exclude<keyof StudySwipeConfig, 'enabled'>;
    label: string;
    face: 'front' | 'back';
  }> = [
    { key: 'frontLeft', label: 'Vuốt trái ←', face: 'front' },
    { key: 'frontRight', label: 'Vuốt phải →', face: 'front' },
    { key: 'frontUp', label: 'Vuốt lên ↑', face: 'front' },
    { key: 'frontDown', label: 'Vuốt xuống ↓', face: 'front' },
    { key: 'backLeft', label: 'Vuốt trái ←', face: 'back' },
    { key: 'backRight', label: 'Vuốt phải →', face: 'back' },
    { key: 'backUp', label: 'Vuốt lên ↑', face: 'back' },
    { key: 'backDown', label: 'Vuốt xuống ↓', face: 'back' },
  ];

  const swipeCfg = settings.studySwipeConfig ?? DEFAULT_STUDY_SWIPE_CONFIG;
  const activeSwipeField = editingSwipeKey
    ? SWIPE_FIELDS.find((f) => f.key === editingSwipeKey) ?? null
    : null;

  const updateSwipeField = (
    key: keyof StudySwipeConfig,
    value: boolean | StudySwipeAction
  ) => {
    void updateSettings({
      studySwipeConfig: {
        ...swipeCfg,
        [key]: value,
      },
    });
  };

  const TAP_FIELDS: Array<{
    key: 'backTapLeft' | 'backTapCenter' | 'backTapRight';
    label: string;
  }> = [
    { key: 'backTapLeft', label: 'Chạm vùng trái' },
    { key: 'backTapCenter', label: 'Chạm vùng giữa' },
    { key: 'backTapRight', label: 'Chạm vùng phải' },
  ];

  const tapCfg = settings.studyTapConfig ?? DEFAULT_STUDY_TAP_CONFIG;
  const activeTapField = editingTapKey
    ? TAP_FIELDS.find((f) => f.key === editingTapKey) ?? null
    : null;

  const updateTapField = <K extends keyof StudyTapConfig>(
    key: K,
    value: StudyTapConfig[K]
  ) => {
    void updateSettings({
      studyTapConfig: {
        ...tapCfg,
        [key]: value,
      },
    });
  };

  useEffect(() => {
    setFeedUrlDraft(settings.feedUrl);
  }, [settings.feedUrl]);

  const loadStats = useCallback(async () => {
    if (!repo) return;
    const [s, d] = await Promise.all([repo.getStorageStats(), repo.getDecks()]);
    setStats(s);
    setDecks(d);
  }, [repo]);

  useEffect(() => {
    void loadStats();
  }, [loadStats, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void loadStats();
    }, [loadStats])
  );

  const handleSaveFeedUrl = async () => {
    await updateSettings({ feedUrl: feedUrlDraft.trim() });
    setSavedUrlNotice(true);
    setTimeout(() => setSavedUrlNotice(false), 2000);
  };

  const handleAddGeminiKey = async () => {
    const cleanKey = newKeyDraft.trim();
    if (!cleanKey) {
      Alert.alert('Thiếu API Key', 'Vui lòng dán Gemini API key trước khi thêm.');
      return;
    }
    if (savedGeminiKeys.some((entry) => entry.key === cleanKey)) {
      Alert.alert('Key đã tồn tại', 'API key này đã có trong danh sách.');
      return;
    }
    const nextIndex = savedGeminiKeys.length + 1;
    const label = newKeyLabel.trim() || `Key ${nextIndex}`;
    const entry: GeminiApiKeyEntry = {
      id: `gkey_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      key: cleanKey,
    };
    const nextList = [...savedGeminiKeys, entry];
    await updateSettings({
      geminiApiKeys: nextList,
      geminiApiKey: nextList[0]?.key ?? '',
    });
    setNewKeyLabel('');
    setNewKeyDraft('');
    setShowNewKey(false);
    setSavedKeyNotice(true);
    setTimeout(() => setSavedKeyNotice(false), 2000);
  };

  const handleDeleteGeminiKey = async (id: string, label: string) => {
    Alert.alert('Xóa API Key?', `Xóa "${label}" khỏi danh sách xoay vòng?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          const nextList = savedGeminiKeys.filter((entry) => entry.id !== id);
          void updateSettings({
            geminiApiKeys: nextList,
            geminiApiKey: nextList[0]?.key ?? '',
          });
        },
      },
    ]);
  };

  const toggleRevealKey = (id: string) => {
    setRevealedKeyIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleManualSync = async () => {
    const cleanUrl = feedUrlDraft.trim();
    if (cleanUrl !== settings.feedUrl) {
      await updateSettings({ feedUrl: cleanUrl });
    }
    if (!cleanUrl) {
      Alert.alert(
        'Chưa có URL nguồn báo',
        'Vui lòng nhập URL GitHub Pages (ví dụ: https://username.github.io/repo/feed).'
      );
      return;
    }
    await syncNow(cleanUrl, false);
    await loadStats();
  };

  const handleImportLocal = async () => {
    await importLocalPack();
    await loadStats();
  };

  const formatLastSync = (iso: string | null) => {
    if (!iso) return 'Chưa từng đồng bộ';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${formatPublishedDate(iso)} lúc ${hh}:${mm}`;
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Sync Section */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="cloud-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Đồng bộ báo tự động (Offline Feed)
          </Text>
        </View>

        <Text style={[styles.label, { color: theme.textSecondary }]}>
          Feed URL (GitHub Pages / manifest.json)
        </Text>
        <View style={styles.urlRow}>
          <TextInput
            value={feedUrlDraft}
            onChangeText={setFeedUrlDraft}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://<user>.github.io/<repo>/feed"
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
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleSaveFeedUrl}
            style={[styles.saveSmallBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={{ color: theme.primaryText, fontWeight: '700', fontSize: 13 }}>
              {savedUrlNotice ? 'Đã lưu' : 'Lưu'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Tự động kiểm tra khi mở app
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Tải ngầm các gói báo mới khi có mạng
            </Text>
          </View>
          <Switch
            value={settings.autoSync}
            onValueChange={(val) => void updateSettings({ autoSync: val })}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={settings.autoSync ? theme.primary : theme.surface}
          />
        </View>

        {syncMessage ? (
          <View
            style={[
              styles.messageBox,
              {
                backgroundColor: syncMessage.startsWith('Lỗi')
                  ? theme.dangerBg
                  : theme.infoBg,
              },
            ]}
          >
            <Text
              style={[
                styles.messageText,
                {
                  color: syncMessage.startsWith('Lỗi')
                    ? theme.danger
                    : theme.info,
                },
              ]}
            >
              {syncMessage}
            </Text>
            <TouchableOpacity onPress={clearSyncMessage}>
              <Ionicons name="close" size={16} color={theme.textMuted} />
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.syncButtons}>
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={syncing}
            onPress={handleManualSync}
            style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color={theme.primaryText} />
            ) : (
              <Ionicons
                name="sync-outline"
                size={18}
                color={theme.primaryText}
              />
            )}
            <Text style={[styles.primaryBtnText, { color: theme.primaryText }]}>
              Đồng bộ ngay
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            disabled={syncing}
            onPress={handleImportLocal}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <Ionicons
              name="folder-open-outline"
              size={18}
              color={theme.primary}
            />
            <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
              Nhập file .json / .json.gz
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Display Defaults */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="reader-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Hiển thị mặc định
          </Text>
        </View>

        <View style={styles.switchRowPlain}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Chế độ tối (Dark mode)
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Dịu mắt hơn khi đọc báo buổi tối
            </Text>
          </View>
          <Switch
            value={settings.darkMode}
            onValueChange={(val) => void updateSettings({ darkMode: val })}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={settings.darkMode ? theme.primary : theme.surface}
          />
        </View>

        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Hiện Furigana / Pinyin
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Phiên âm ngay phía trên chữ Hán / Kanji
            </Text>
          </View>
          <Switch
            value={settings.showFuriganaPinyin}
            onValueChange={(val) =>
              void updateSettings({ showFuriganaPinyin: val })
            }
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={
              settings.showFuriganaPinyin ? theme.primary : theme.surface
            }
          />
        </View>

        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Hiện âm Hán-Việt
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Hiển thị trong từ điển nhanh & Flashcard
            </Text>
          </View>
          <Switch
            value={settings.showHanViet}
            onValueChange={(val) => void updateSettings({ showHanViet: val })}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={settings.showHanViet ? theme.primary : theme.surface}
          />
        </View>

        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Mặc định hiện bản dịch tiếng Việt
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Tự động mở dịch đoạn & câu trong bài báo
            </Text>
          </View>
          <Switch
            value={settings.showTranslations}
            onValueChange={(val) =>
              void updateSettings({ showTranslations: val })
            }
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={
              settings.showTranslations ? theme.primary : theme.surface
            }
          />
        </View>

        {/* Highlight words by JLPT / HSK 3.0 level */}
        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Tô màu từ theo cấp độ (JLPT / HSK 3.0)
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Đánh dấu từ vựng theo màu cấp độ khi đọc báo
            </Text>
          </View>
          <Switch
            value={settings.highlightMode !== 'off'}
            onValueChange={(val) =>
              void updateSettings({ highlightMode: val ? 'level' : 'off' })
            }
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={
              settings.highlightMode !== 'off' ? theme.primary : theme.surface
            }
          />
        </View>
      </View>

      {/* Default TTS Speed */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="volume-high-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Tốc độ đọc TTS mặc định
          </Text>
        </View>
        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          Sử dụng giọng đọc offline tích hợp trên thiết bị (ja-JP, zh-CN, zh-TW, de-DE).
        </Text>
        <PickerRow
          label="Tốc độ đọc"
          valueLabel={`${settings.defaultTtsRate}x`}
          theme={theme}
          onPress={() => setActivePicker('ttsSpeed')}
        />
      </View>

      {/* Default Anki Deck by Language */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="layers-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Bộ thẻ Anki mặc định khi đọc
          </Text>
        </View>
        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          App tự nhận diện ngôn ngữ bài báo / truyện đang đọc. Chọn bộ thẻ mặc
          định để thêm nhanh 1 chạm (hoặc vuốt lên) không cần chọn lại.
        </Text>

        <PickerRow
          label="Tiếng Nhật (JA)"
          valueLabel={getDeckLabel(settings.defaultDeckIdJa)}
          theme={theme}
          onPress={() => setActivePicker('deckJa')}
        />
        <PickerRow
          label="Tiếng Trung (ZH)"
          valueLabel={getDeckLabel(settings.defaultDeckIdZh)}
          theme={theme}
          onPress={() => setActivePicker('deckZh')}
        />
        <PickerRow
          label="Tiếng Đức (DE)"
          valueLabel={getDeckLabel(settings.defaultDeckIdDe)}
          theme={theme}
          onPress={() => setActivePicker('deckDe')}
        />
      </View>

      {/* Customizable Study Touch Controls */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="finger-print-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Thao tác chạm khi học Flashcards
          </Text>
        </View>

        <View style={styles.switchRowPlain}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Chạm mặt trước để lật đáp án luôn
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Chạm trực tiếp vào thân thẻ để mở nghĩa và ví dụ
            </Text>
          </View>
          <Switch
            value={tapCfg.tapFrontToReveal}
            onValueChange={(val) => updateTapField('tapFrontToReveal', val)}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={tapCfg.tapFrontToReveal ? theme.primary : theme.surface}
          />
        </View>

        <View style={[styles.switchRow, { borderTopColor: theme.divider }]}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Chạm mặt sau để chọn Khó / Tốt / Dễ...
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Chia thân thẻ mặt sau thành 3 vùng: Trái · Giữa · Phải
            </Text>
          </View>
          <Switch
            value={tapCfg.tapBackEnabled}
            onValueChange={(val) => updateTapField('tapBackEnabled', val)}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={tapCfg.tapBackEnabled ? theme.primary : theme.surface}
          />
        </View>

        {tapCfg.tapBackEnabled ? (
          <>
            <View style={styles.swipeList}>
              {TAP_FIELDS.map((field) => (
                <PickerRow
                  key={field.key}
                  label={field.label}
                  valueLabel={SWIPE_ACTION_LABELS[tapCfg[field.key]]}
                  theme={theme}
                  onPress={() => {
                    setEditingSwipeKey(null);
                    setEditingTapKey(field.key);
                  }}
                />
              ))}
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() =>
                void updateSettings({
                  studyTapConfig: { ...DEFAULT_STUDY_TAP_CONFIG },
                })
              }
              style={styles.resetSwipeRow}
            >
              <Ionicons
                name="refresh-outline"
                size={15}
                color={theme.textSecondary}
              />
              <Text
                style={{
                  color: theme.textSecondary,
                  fontSize: 12.5,
                  fontWeight: '600',
                }}
              >
                Khôi phục chạm mặc định
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>

      {/* Customizable Study Swipes */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="hand-left-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Thao tác vuốt khi học Flashcards
          </Text>
        </View>

        <View style={styles.switchRowPlain}>
          <View style={styles.switchInfo}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Bật thao tác vuốt
            </Text>
            <Text style={[styles.rowSub, { color: theme.textMuted }]}>
              Tùy chỉnh hành động cho từng hướng vuốt ở mặt trước và mặt sau
            </Text>
          </View>
          <Switch
            value={swipeCfg.enabled}
            onValueChange={(val) => updateSwipeField('enabled', val)}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={swipeCfg.enabled ? theme.primary : theme.surface}
          />
        </View>

        {swipeCfg.enabled ? (
          <>
            <Text
              style={[
                styles.label,
                { color: theme.textSecondary, marginTop: spacing.xs },
              ]}
            >
              Mặt trước (chưa lật đáp án)
            </Text>
            <View style={styles.swipeList}>
              {SWIPE_FIELDS.filter((f) => f.face === 'front').map((field) => (
                <PickerRow
                  key={field.key}
                  label={field.label}
                  valueLabel={SWIPE_ACTION_LABELS[swipeCfg[field.key]]}
                  theme={theme}
                  onPress={() => {
                    setEditingTapKey(null);
                    setEditingSwipeKey(field.key);
                  }}
                />
              ))}
            </View>

            <Text
              style={[
                styles.label,
                { color: theme.textSecondary, marginTop: spacing.xs },
              ]}
            >
              Mặt sau (đã lật đáp án)
            </Text>
            <View style={styles.swipeList}>
              {SWIPE_FIELDS.filter((f) => f.face === 'back').map((field) => (
                <PickerRow
                  key={field.key}
                  label={field.label}
                  valueLabel={SWIPE_ACTION_LABELS[swipeCfg[field.key]]}
                  theme={theme}
                  onPress={() => {
                    setEditingTapKey(null);
                    setEditingSwipeKey(field.key);
                  }}
                />
              ))}
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() =>
                void updateSettings({
                  studySwipeConfig: { ...DEFAULT_STUDY_SWIPE_CONFIG },
                })
              }
              style={styles.resetSwipeRow}
            >
              <Ionicons
                name="refresh-outline"
                size={15}
                color={theme.textSecondary}
              />
              <Text
                style={{
                  color: theme.textSecondary,
                  fontSize: 12.5,
                  fontWeight: '600',
                }}
              >
                Khôi phục thao tác vuốt mặc định
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
      </View>

      {/* Gemini AI Optional Analysis Card */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="sparkles-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Phân tích AI & Từ vựng (Gemini — Tùy chọn)
          </Text>
        </View>

        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          Lấy API key miễn phí tại aistudio.google.com. Thêm không giới hạn key
          — khi một key hết quota (HTTP 429), ứng dụng sẽ tự động xoay vòng sang
          key tiếp theo. Mọi phân tích câu & từ vựng AI đều được lưu vĩnh viễn
          offline trên SQLite.
        </Text>

        {/* Add New Key Form */}
        <View style={styles.addKeyBox}>
          <Text style={[styles.label, { color: theme.textSecondary }]}>
            Thêm Gemini API Key mới
          </Text>
          <TextInput
            value={newKeyLabel}
            onChangeText={setNewKeyLabel}
            placeholder={`Nhãn gợi nhớ (vd: Key ${savedGeminiKeys.length + 1}, Gmail phụ)`}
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
          <View style={styles.urlRow}>
            <TextInput
              value={newKeyDraft}
              onChangeText={setNewKeyDraft}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showNewKey}
              placeholder="Dán API key (AIza...)"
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
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setShowNewKey((v) => !v)}
              style={[
                styles.iconSquareBtn,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.borderSubtle,
                },
              ]}
              accessibilityLabel={showNewKey ? 'Ẩn API key' : 'Hiện API key'}
            >
              <Ionicons
                name={showNewKey ? 'eye-off-outline' : 'eye-outline'}
                size={18}
                color={theme.textSecondary}
              />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => void handleAddGeminiKey()}
            style={[styles.addKeyBtn, { backgroundColor: theme.primary }]}
          >
            <Ionicons name="add" size={18} color={theme.primaryText} />
            <Text style={{ color: theme.primaryText, fontWeight: '700', fontSize: 13.5 }}>
              {savedKeyNotice ? 'Đã thêm Key!' : 'Thêm Key'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Saved Keys List */}
        <Text style={[styles.label, { color: theme.textSecondary, marginTop: 4 }]}>
          Danh sách API key đã lưu ({savedGeminiKeys.length})
        </Text>
        {savedGeminiKeys.length === 0 ? (
          <Text style={[styles.rowSub, { color: theme.textMuted, fontStyle: 'italic' }]}>
            Chưa có API key nào. Chế độ phân tích câu offline vẫn hoạt động bình thường.
          </Text>
        ) : (
          <View style={styles.keyList}>
            {savedGeminiKeys.map((entry, idx) => {
              const revealed = Boolean(revealedKeyIds[entry.id]);
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.keyRow,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <View style={styles.keyRowInfo}>
                    <Text
                      numberOfLines={1}
                      style={[styles.keyRowLabel, { color: theme.text }]}
                    >
                      #{idx + 1} · {entry.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      selectable={revealed}
                      style={[styles.keyRowValue, { color: theme.textMuted }]}
                    >
                      {revealed ? entry.key : maskApiKey(entry.key)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => toggleRevealKey(entry.id)}
                    hitSlop={6}
                    style={styles.keyRowAction}
                    accessibilityLabel={revealed ? 'Ẩn key' : 'Hiện key'}
                  >
                    <Ionicons
                      name={revealed ? 'eye-off-outline' : 'eye-outline'}
                      size={18}
                      color={theme.textSecondary}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => void handleDeleteGeminiKey(entry.id, entry.label)}
                    hitSlop={6}
                    style={styles.keyRowAction}
                    accessibilityLabel="Xóa key"
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={theme.danger}
                    />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        <PickerRow
          label="Model Gemini"
          valueLabel={
            settings.geminiModel === 'auto'
              ? 'Tự động'
              : settings.geminiModel
          }
          description="Tự chọn model khả dụng tốt nhất cho key"
          theme={theme}
          onPress={() => setActivePicker('geminiModel')}
          style={{ marginTop: spacing.xs }}
        />
      </View>

      {/* Offline Storage Stats */}
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Ionicons name="server-outline" size={19} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Bộ nhớ offline trên máy
          </Text>
        </View>

        <View style={styles.statsGrid}>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.articleCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Bài báo
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.bookCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Sách
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.vocabCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Từ vựng
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.cardCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Flashcards
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.deckCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Bộ thẻ
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.reviewLogCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Lượt ôn
            </Text>
          </View>
          <View
            style={[styles.statBox, { backgroundColor: theme.surfaceAlt }]}
          >
            <Text style={[styles.statNum, { color: theme.text }]}>
              {stats?.syncedPackCount ?? 0}
            </Text>
            <Text style={[styles.statLbl, { color: theme.textMuted }]}>
              Gói tin
            </Text>
          </View>
        </View>

        <Text style={[styles.lastSyncText, { color: theme.textMuted }]}>
          Lần đồng bộ gần nhất: {formatLastSync(stats?.lastSyncAt ?? null)}
        </Text>
      </View>
      {/* Unified Picker Modals */}
      <PickerModal
        visible={activePicker === 'ttsSpeed'}
        title="Tốc độ đọc TTS mặc định"
        options={ttsSpeedOptions}
        selectedValue={String(settings.defaultTtsRate)}
        theme={theme}
        onSelect={(val) =>
          void updateSettings({ defaultTtsRate: Number(val) || 1.0 })
        }
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activePicker === 'deckJa'}
        title="Bộ thẻ mặc định · Tiếng Nhật (JA)"
        options={deckPickerOptions}
        selectedValue={settings.defaultDeckIdJa || 'ask'}
        theme={theme}
        onSelect={(val) => void updateSettings({ defaultDeckIdJa: val })}
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activePicker === 'deckZh'}
        title="Bộ thẻ mặc định · Tiếng Trung (ZH)"
        options={deckPickerOptions}
        selectedValue={settings.defaultDeckIdZh || 'ask'}
        theme={theme}
        onSelect={(val) => void updateSettings({ defaultDeckIdZh: val })}
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activePicker === 'deckDe'}
        title="Bộ thẻ mặc định · Tiếng Đức (DE)"
        options={deckPickerOptions}
        selectedValue={settings.defaultDeckIdDe || 'ask'}
        theme={theme}
        onSelect={(val) => void updateSettings({ defaultDeckIdDe: val })}
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activePicker === 'geminiModel'}
        title="Chọn Model Gemini"
        options={geminiModelOptions}
        selectedValue={settings.geminiModel}
        theme={theme}
        onSelect={(val) => void updateSettings({ geminiModel: val })}
        onClose={() => setActivePicker(null)}
      />

      <PickerModal
        visible={activeSwipeField !== null || activeTapField !== null}
        title={
          activeSwipeField
            ? `${activeSwipeField.face === 'front' ? 'Mặt trước' : 'Mặt sau'} · ${activeSwipeField.label}`
            : activeTapField
              ? `Mặt sau · ${activeTapField.label}`
              : ''
        }
        options={(activeSwipeField
          ? activeSwipeField.face === 'front'
            ? FRONT_SWIPE_ACTIONS
            : BACK_SWIPE_ACTIONS
          : BACK_SWIPE_ACTIONS
        ).map((action) => ({
          value: action,
          label: SWIPE_ACTION_LABELS[action],
        }))}
        selectedValue={
          activeSwipeField
            ? swipeCfg[activeSwipeField.key]
            : activeTapField
              ? tapCfg[activeTapField.key]
              : 'none'
        }
        theme={theme}
        onSelect={(action) => {
          if (activeSwipeField) {
            updateSwipeField(activeSwipeField.key, action as StudySwipeAction);
          } else if (activeTapField) {
            updateTapField(activeTapField.key, action as StudySwipeAction);
          }
        }}
        onClose={() => {
          setEditingSwipeKey(null);
          setEditingTapKey(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.sm + 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: 2,
  },
  sectionTitle: {
    ...typography.sectionTitle,
    fontSize: 16,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  urlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 14,
  },
  saveSmallBtn: {
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSquareBtn: {
    width: 42,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearKeyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  addKeyBox: {
    gap: spacing.xs + 2,
    marginTop: 2,
  },
  addKeyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
  },
  keyList: {
    gap: spacing.xs + 2,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  keyRowInfo: {
    flex: 1,
    gap: 2,
  },
  keyRowLabel: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  keyRowValue: {
    fontSize: 12,
    fontFamily: 'monospace',
  },
  keyRowAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRowPlain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: 4,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: spacing.sm + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  switchInfo: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  speedPill: {
    flex: 1,
    minWidth: 52,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  modelPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  optionPillText: {
    fontSize: 13,
    fontWeight: '600',
  },
  messageBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.sm + 2,
    borderRadius: radius.sm,
  },
  messageText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  syncButtons: {
    gap: spacing.sm,
    marginTop: 2,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  primaryBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statBox: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  statNum: {
    fontSize: 20,
    fontWeight: '700',
  },
  statLbl: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  lastSyncText: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
  },
  swipeList: {
    gap: 6,
  },
  swipeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  swipeRowLabel: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  swipeRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  swipeRowValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  resetSwipeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: spacing.xs + 2,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  modalOptionText: {
    fontSize: 15,
  },
});

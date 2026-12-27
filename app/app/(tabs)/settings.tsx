import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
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
  type Deck,
  type StorageStats,
  type StudySwipeAction,
  type StudySwipeConfig,
  type StudyTapConfig,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import {
  formatPublishedDate,
  radius,
  spacing,
  TTS_SPEEDS,
  typography,
} from '../../src/ui/theme';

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
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(settings.geminiApiKey);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [savedKeyNotice, setSavedKeyNotice] = useState(false);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [savedUrlNotice, setSavedUrlNotice] = useState(false);
  const [editingSwipeKey, setEditingSwipeKey] = useState<
    Exclude<keyof StudySwipeConfig, 'enabled'> | null
  >(null);
  const [editingTapKey, setEditingTapKey] = useState<
    'backTapLeft' | 'backTapCenter' | 'backTapRight' | null
  >(null);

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

  useEffect(() => {
    setGeminiKeyDraft(settings.geminiApiKey);
  }, [settings.geminiApiKey]);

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

  const handleSaveGeminiKey = async () => {
    await updateSettings({ geminiApiKey: geminiKeyDraft.trim() });
    setSavedKeyNotice(true);
    setTimeout(() => setSavedKeyNotice(false), 2000);
  };

  const handleClearGeminiKey = async () => {
    setGeminiKeyDraft('');
    await updateSettings({ geminiApiKey: '' });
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
          Sử dụng giọng đọc offline tích hợp trên thiết bị (ja-JP, zh-CN, zh-TW).
        </Text>
        <View style={styles.pillRow}>
          {TTS_SPEEDS.map((spd) => {
            const active = Math.abs(settings.defaultTtsRate - spd) < 0.03;
            return (
              <TouchableOpacity
                key={spd}
                activeOpacity={0.75}
                onPress={() => void updateSettings({ defaultTtsRate: spd })}
                style={[
                  styles.speedPill,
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
                    styles.optionPillText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {spd}x
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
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
          App tự nhận diện bài báo / truyện đang đọc là tiếng Nhật hay tiếng
          Trung. Chọn bộ thẻ mặc định để thêm nhanh 1 chạm (hoặc vuốt lên) không
          cần chọn lại.
        </Text>

        <Text style={[styles.label, { color: theme.textSecondary, marginTop: 4 }]}>
          Khi đọc tiếng Nhật (JA)
        </Text>
        <View style={styles.pillRow}>
          {[{ id: 'ask', name: 'Tự chọn mỗi lần' }, ...decks].map((opt) => {
            const active = (settings.defaultDeckIdJa || 'ask') === opt.id;
            return (
              <TouchableOpacity
                key={`ja-${opt.id}`}
                activeOpacity={0.75}
                onPress={() => void updateSettings({ defaultDeckIdJa: opt.id })}
                style={[
                  styles.modelPill,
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
                    styles.optionPillText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {opt.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: theme.textSecondary, marginTop: 6 }]}>
          Khi đọc tiếng Trung (ZH)
        </Text>
        <View style={styles.pillRow}>
          {[{ id: 'ask', name: 'Tự chọn mỗi lần' }, ...decks].map((opt) => {
            const active = (settings.defaultDeckIdZh || 'ask') === opt.id;
            return (
              <TouchableOpacity
                key={`zh-${opt.id}`}
                activeOpacity={0.75}
                onPress={() => void updateSettings({ defaultDeckIdZh: opt.id })}
                style={[
                  styles.modelPill,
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
                    styles.optionPillText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {opt.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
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
                <TouchableOpacity
                  key={field.key}
                  activeOpacity={0.75}
                  onPress={() => {
                    setEditingSwipeKey(null);
                    setEditingTapKey(field.key);
                  }}
                  style={[
                    styles.swipeRow,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.swipeRowLabel, { color: theme.text }]}>
                    {field.label}
                  </Text>
                  <View style={styles.swipeRowRight}>
                    <Text
                      style={[
                        styles.swipeRowValue,
                        { color: theme.primary },
                      ]}
                    >
                      {SWIPE_ACTION_LABELS[tapCfg[field.key]]}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={theme.textMuted}
                    />
                  </View>
                </TouchableOpacity>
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
                <TouchableOpacity
                  key={field.key}
                  activeOpacity={0.75}
                  onPress={() => {
                    setEditingTapKey(null);
                    setEditingSwipeKey(field.key);
                  }}
                  style={[
                    styles.swipeRow,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.swipeRowLabel, { color: theme.text }]}>
                    {field.label}
                  </Text>
                  <View style={styles.swipeRowRight}>
                    <Text
                      style={[
                        styles.swipeRowValue,
                        { color: theme.primary },
                      ]}
                    >
                      {SWIPE_ACTION_LABELS[swipeCfg[field.key]]}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={theme.textMuted}
                    />
                  </View>
                </TouchableOpacity>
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
                <TouchableOpacity
                  key={field.key}
                  activeOpacity={0.75}
                  onPress={() => {
                    setEditingTapKey(null);
                    setEditingSwipeKey(field.key);
                  }}
                  style={[
                    styles.swipeRow,
                    {
                      backgroundColor: theme.surfaceAlt,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.swipeRowLabel, { color: theme.text }]}>
                    {field.label}
                  </Text>
                  <View style={styles.swipeRowRight}>
                    <Text
                      style={[
                        styles.swipeRowValue,
                        { color: theme.primary },
                      ]}
                    >
                      {SWIPE_ACTION_LABELS[swipeCfg[field.key]]}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={theme.textMuted}
                    />
                  </View>
                </TouchableOpacity>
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
            Phân tích câu chuyên sâu (Gemini AI — Tùy chọn)
          </Text>
        </View>

        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          Lấy API key miễn phí tại aistudio.google.com. Khi ấn giữ câu và chọn
          phân tích sâu, kết quả AI được lưu vĩnh viễn offline trên SQLite để
          không tốn lượt gọi lại.
        </Text>

        <Text style={[styles.label, { color: theme.textSecondary }]}>
          Gemini API Key
        </Text>
        <View style={styles.urlRow}>
          <TextInput
            value={geminiKeyDraft}
            onChangeText={setGeminiKeyDraft}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry={!showGeminiKey}
            placeholder="AIza..."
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
            onPress={() => setShowGeminiKey((v) => !v)}
            style={[
              styles.iconSquareBtn,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.borderSubtle,
              },
            ]}
            accessibilityLabel={showGeminiKey ? 'Ẩn API key' : 'Hiện API key'}
          >
            <Ionicons
              name={showGeminiKey ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color={theme.textSecondary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => void handleSaveGeminiKey()}
            style={[styles.saveSmallBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={{ color: theme.primaryText, fontWeight: '700', fontSize: 13 }}>
              {savedKeyNotice ? 'Đã lưu' : 'Lưu'}
            </Text>
          </TouchableOpacity>
        </View>

        {settings.geminiApiKey.trim().length > 0 ? (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => void handleClearGeminiKey()}
            style={styles.clearKeyRow}
          >
            <Ionicons name="trash-outline" size={14} color={theme.danger} />
            <Text style={{ color: theme.danger, fontSize: 12.5, fontWeight: '600' }}>
              Xóa API key đã lưu
            </Text>
          </TouchableOpacity>
        ) : null}

        <Text style={[styles.label, { color: theme.textSecondary, marginTop: 2 }]}>
          Model Gemini
        </Text>
        <View style={styles.pillRow}>
          {GEMINI_MODEL_OPTIONS.map((model) => {
            const active = settings.geminiModel === model;
            const label = model === 'auto' ? 'Tự động' : model;
            return (
              <TouchableOpacity
                key={model}
                activeOpacity={0.75}
                onPress={() => void updateSettings({ geminiModel: model })}
                style={[
                  styles.modelPill,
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
                    styles.optionPillText,
                    { color: active ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={[styles.rowSub, { color: theme.textMuted }]}>
          Chế độ Tự động sẽ hỏi trực tiếp Gemini API để chọn model khả dụng tốt
          nhất cho key của bạn (ưu tiên gemini-helium → gemini-3.8-flash →
          gemini-3.5-flash-lite).
        </Text>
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
      <Modal
        visible={activeSwipeField !== null || activeTapField !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setEditingSwipeKey(null);
          setEditingTapKey(null);
        }}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={styles.modalDismiss}
            onPress={() => {
              setEditingSwipeKey(null);
              setEditingTapKey(null);
            }}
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
            <View style={[styles.modalHandle, { backgroundColor: theme.border }]} />
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              {activeSwipeField
                ? `${activeSwipeField.face === 'front' ? 'Mặt trước' : 'Mặt sau'} · ${activeSwipeField.label}`
                : activeTapField
                  ? `Mặt sau · ${activeTapField.label}`
                  : ''}
            </Text>
            {activeSwipeField
              ? (activeSwipeField.face === 'front'
                  ? FRONT_SWIPE_ACTIONS
                  : BACK_SWIPE_ACTIONS
                ).map((action) => {
                  const selected = swipeCfg[activeSwipeField.key] === action;
                  return (
                    <TouchableOpacity
                      key={action}
                      activeOpacity={0.75}
                      onPress={() => {
                        updateSwipeField(activeSwipeField.key, action);
                        setEditingSwipeKey(null);
                      }}
                      style={[
                        styles.modalOption,
                        {
                          backgroundColor: selected
                            ? theme.primaryMuted
                            : 'transparent',
                          borderBottomColor: theme.divider,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modalOptionText,
                          {
                            color: selected ? theme.primary : theme.text,
                            fontWeight: selected ? '700' : '500',
                          },
                        ]}
                      >
                        {SWIPE_ACTION_LABELS[action]}
                      </Text>
                      {selected ? (
                        <Ionicons
                          name="checkmark"
                          size={18}
                          color={theme.primary}
                        />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              : activeTapField
                ? BACK_SWIPE_ACTIONS.map((action) => {
                    const selected = tapCfg[activeTapField.key] === action;
                    return (
                      <TouchableOpacity
                        key={action}
                        activeOpacity={0.75}
                        onPress={() => {
                          updateTapField(activeTapField.key, action);
                          setEditingTapKey(null);
                        }}
                        style={[
                          styles.modalOption,
                          {
                            backgroundColor: selected
                              ? theme.primaryMuted
                              : 'transparent',
                            borderBottomColor: theme.divider,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.modalOptionText,
                            {
                              color: selected ? theme.primary : theme.text,
                              fontWeight: selected ? '700' : '500',
                            },
                          ]}
                        >
                          {SWIPE_ACTION_LABELS[action]}
                        </Text>
                        {selected ? (
                          <Ionicons
                            name="checkmark"
                            size={18}
                            color={theme.primary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                : null}
          </View>
        </View>
      </Modal>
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

import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { HighlightMode, TTSPlayerState } from '../../core';
import { radius, spacing, ThemeColors } from '../theme';

const PICKER_TTS_SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0] as const;
const PICKER_FONT_SIZES = [15, 16, 18, 20, 22, 24, 26, 28] as const;

interface ReaderControlsBarProps {
  theme: ThemeColors;
  showRuby: boolean;
  highlightMode: HighlightMode;
  showTranslations: boolean;
  fontSize: number;
  language: 'ja' | 'zh';
  onToggleRuby: () => void;
  onChangeHighlight: (mode: HighlightMode) => void;
  onToggleTranslations: () => void;
  onCycleFontSize: () => void;
}

const HIGHLIGHT_LABELS: Record<HighlightMode, string> = {
  off: 'Tắt màu',
  level: 'Cấp độ',
  status: 'Trạng thái',
};

export function ReaderControlsBar({
  theme,
  showRuby,
  highlightMode,
  showTranslations,
  fontSize,
  language,
  onToggleRuby,
  onChangeHighlight,
  onToggleTranslations,
  onCycleFontSize,
}: ReaderControlsBarProps) {
  const rubyLabel = language === 'ja' ? 'Furigana' : 'Pinyin';

  const cycleHighlight = () => {
    const order: HighlightMode[] = ['off', 'level', 'status'];
    const idx = order.indexOf(highlightMode);
    onChangeHighlight(order[(idx + 1) % order.length]);
  };

  return (
    <View
      style={[
        styles.topBar,
        {
          backgroundColor: theme.surface,
          borderBottomColor: theme.borderSubtle,
        },
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.controlsRow}
      >
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onToggleRuby}
          style={[
            styles.chip,
            {
              backgroundColor: showRuby ? theme.primaryMuted : theme.surfaceAlt,
              borderColor: showRuby ? theme.primary : theme.borderSubtle,
            },
          ]}
        >
          <Ionicons
            name="text-outline"
            size={14}
            color={showRuby ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.chipText,
              { color: showRuby ? theme.primary : theme.textSecondary },
            ]}
          >
            {rubyLabel}: {showRuby ? 'Bật' : 'Tắt'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={cycleHighlight}
          style={[
            styles.chip,
            {
              backgroundColor:
                highlightMode !== 'off' ? theme.primaryMuted : theme.surfaceAlt,
              borderColor:
                highlightMode !== 'off' ? theme.primary : theme.borderSubtle,
            },
          ]}
        >
          <Ionicons
            name="color-palette-outline"
            size={14}
            color={highlightMode !== 'off' ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.chipText,
              {
                color:
                  highlightMode !== 'off' ? theme.primary : theme.textSecondary,
              },
            ]}
          >
            Tô màu: {HIGHLIGHT_LABELS[highlightMode]}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onToggleTranslations}
          style={[
            styles.chip,
            {
              backgroundColor: showTranslations
                ? theme.primaryMuted
                : theme.surfaceAlt,
              borderColor: showTranslations ? theme.primary : theme.borderSubtle,
            },
          ]}
        >
          <Ionicons
            name="language-outline"
            size={14}
            color={showTranslations ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.chipText,
              {
                color: showTranslations ? theme.primary : theme.textSecondary,
              },
            ]}
          >
            Dịch Việt: {showTranslations ? 'Hiện' : 'Ẩn'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onCycleFontSize}
          style={[
            styles.chip,
            {
              backgroundColor: theme.surfaceAlt,
              borderColor: theme.borderSubtle,
            },
          ]}
        >
          <Text style={[styles.chipText, { color: theme.textSecondary }]}>
            A {fontSize}px
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

export interface QuickNavOption {
  id: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}

interface TTSPlayerBarProps {
  theme: ThemeColors;
  playerState: TTSPlayerState;
  fontSize?: number;
  quickNavOptions?: QuickNavOption[];
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
  onToggleRepeat?: () => void;
  onSelectRate: (rate: number) => void;
  onSelectFontSize?: (size: number) => void;
}

export function TTSPlayerBar({
  theme,
  playerState,
  fontSize = 20,
  quickNavOptions,
  onPlayPause,
  onPrev,
  onNext,
  onStop,
  onToggleRepeat,
  onSelectRate,
  onSelectFontSize,
}: TTSPlayerBarProps) {
  const { isPlaying, currentIndex, totalSentences, rate, repeatAll } = playerState;
  const hasSentences = totalSentences > 0;
  const [pickerTab, setPickerTab] = useState<'speed' | 'font' | null>(null);
  const [navMenuVisible, setNavMenuVisible] = useState(false);

  const formattedRate = Number.isInteger(rate) ? `${rate}x` : `${Number(rate.toFixed(2))}x`;
  const hasQuickNav = Boolean(quickNavOptions && quickNavOptions.length > 0);

  return (
    <>
      <View
        style={[
          styles.playerWrap,
          {
            backgroundColor: theme.surfaceElevated,
            borderTopColor: theme.border,
          },
        ]}
      >
        <View style={styles.playerMainRow}>
          {/* Left: Sentence counter (long-press opens Quick Nav menu) */}
          <TouchableOpacity
            activeOpacity={hasQuickNav ? 0.65 : 1}
            disabled={!hasQuickNav}
            delayLongPress={320}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onLongPress={() => setNavMenuVisible(true)}
            style={styles.playerLeft}
            accessibilityLabel="Vị trí câu hiện tại, nhấn giữ để mở menu điều hướng nhanh"
          >
            <Ionicons name="headset-outline" size={14} color={theme.primary} />
            <Text
              numberOfLines={1}
              style={[styles.sentenceCount, { color: theme.textSecondary }]}
            >
              {hasSentences ? `${currentIndex + 1}/${totalSentences}` : '—'}
            </Text>
          </TouchableOpacity>

          {/* Middle: Speed + Font Size scroll-up triggers */}
          <View style={styles.midPills}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setPickerTab('speed')}
              style={[
                styles.compactPill,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.borderSubtle,
                },
              ]}
              accessibilityLabel="Chọn tốc độ đọc"
            >
              <Text style={[styles.compactPillText, { color: theme.primary }]}>
                {formattedRate}
              </Text>
              <Ionicons name="chevron-up" size={12} color={theme.textMuted} />
            </TouchableOpacity>

            {onSelectFontSize ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setPickerTab('font')}
                style={[
                  styles.compactPill,
                  {
                    backgroundColor: theme.surfaceAlt,
                    borderColor: theme.borderSubtle,
                  },
                ]}
                accessibilityLabel="Chỉnh cỡ chữ"
              >
                <Text style={[styles.compactPillText, { color: theme.text }]}>
                  Aa
                </Text>
                <Ionicons name="chevron-up" size={12} color={theme.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Right: Transport controls */}
          <View style={styles.transportRow}>
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={!hasSentences || currentIndex <= 0}
              onPress={onPrev}
              style={[
                styles.smallControl,
                {
                  backgroundColor: theme.surfaceAlt,
                  opacity: !hasSentences || currentIndex <= 0 ? 0.4 : 1,
                },
              ]}
              accessibilityLabel="Câu trước"
            >
              <Ionicons name="play-skip-back" size={16} color={theme.text} />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              disabled={!hasSentences}
              onPress={onPlayPause}
              style={[
                styles.playControl,
                {
                  backgroundColor: theme.primary,
                  opacity: hasSentences ? 1 : 0.4,
                },
              ]}
              accessibilityLabel={isPlaying ? 'Tạm dừng' : 'Phát'}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={20}
                color={theme.primaryText}
                style={!isPlaying ? { marginLeft: 2 } : undefined}
              />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.7}
              disabled={!hasSentences || (!repeatAll && currentIndex >= totalSentences - 1)}
              onPress={onNext}
              style={[
                styles.smallControl,
                {
                  backgroundColor: theme.surfaceAlt,
                  opacity:
                    !hasSentences || (!repeatAll && currentIndex >= totalSentences - 1) ? 0.4 : 1,
                },
              ]}
              accessibilityLabel="Câu tiếp"
            >
              <Ionicons name="play-skip-forward" size={16} color={theme.text} />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.7}
              disabled={!isPlaying && currentIndex === 0}
              onPress={onStop}
              style={[
                styles.smallControl,
                {
                  backgroundColor: theme.surfaceAlt,
                  opacity: !isPlaying && currentIndex === 0 ? 0.4 : 1,
                },
              ]}
              accessibilityLabel="Dừng"
            >
              <Ionicons name="stop" size={14} color={theme.textSecondary} />
            </TouchableOpacity>

            {onToggleRepeat ? (
              <TouchableOpacity
                activeOpacity={0.75}
                disabled={!hasSentences}
                onPress={onToggleRepeat}
                style={[
                  styles.smallControl,
                  {
                    backgroundColor: repeatAll
                      ? theme.primaryMuted
                      : theme.surfaceAlt,
                    borderWidth: repeatAll ? 1 : 0,
                    borderColor: repeatAll ? theme.primary : 'transparent',
                    opacity: hasSentences ? 1 : 0.4,
                  },
                ]}
                accessibilityLabel={
                  repeatAll ? 'Đang bật lặp lại toàn bộ' : 'Bật lặp lại toàn bộ bài'
                }
              >
                <Ionicons
                  name="repeat"
                  size={16}
                  color={repeatAll ? theme.primary : theme.textSecondary}
                />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {/* Scroll-up picker modal for Speed & Font Size */}
      <Modal
        visible={pickerTab !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerTab(null)}
      >
        <View style={[styles.pickerBackdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={styles.pickerDismiss}
            onPress={() => setPickerTab(null)}
          />
          <View
            style={[
              styles.pickerSheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
              },
            ]}
          >
            <View style={[styles.pickerHandle, { backgroundColor: theme.border }]} />
            <View style={styles.pickerHeaderRow}>
              <View style={styles.pickerTabs}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setPickerTab('speed')}
                  style={[
                    styles.pickerTabBtn,
                    {
                      backgroundColor:
                        pickerTab === 'speed' ? theme.primaryMuted : theme.surfaceAlt,
                      borderColor:
                        pickerTab === 'speed' ? theme.primary : theme.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons
                    name="speedometer-outline"
                    size={15}
                    color={pickerTab === 'speed' ? theme.primary : theme.textSecondary}
                  />
                  <Text
                    style={[
                      styles.pickerTabText,
                      {
                        color: pickerTab === 'speed' ? theme.primary : theme.textSecondary,
                      },
                    ]}
                  >
                    Tốc độ ({formattedRate})
                  </Text>
                </TouchableOpacity>

                {onSelectFontSize ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => setPickerTab('font')}
                    style={[
                      styles.pickerTabBtn,
                      {
                        backgroundColor:
                          pickerTab === 'font' ? theme.primaryMuted : theme.surfaceAlt,
                        borderColor:
                          pickerTab === 'font' ? theme.primary : theme.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.pickerTabText,
                        {
                          color:
                            pickerTab === 'font' ? theme.primary : theme.textSecondary,
                        },
                      ]}
                    >
                      Aa Cỡ chữ ({fontSize}px)
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                onPress={() => setPickerTab(null)}
                hitSlop={8}
                accessibilityLabel="Đóng"
              >
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.pickerList}
            >
              {pickerTab === 'speed'
                ? PICKER_TTS_SPEEDS.map((spd) => {
                    const active = Math.abs(rate - spd) < 0.03;
                    const label = Number.isInteger(spd) ? `${spd}.0x` : `${spd}x`;
                    return (
                      <TouchableOpacity
                        key={`spd-${spd}`}
                        activeOpacity={0.75}
                        onPress={() => {
                          onSelectRate(spd);
                          setPickerTab(null);
                        }}
                        style={[
                          styles.pickerOption,
                          {
                            backgroundColor: active
                              ? theme.primaryMuted
                              : 'transparent',
                            borderColor: active
                              ? theme.primary + '55'
                              : theme.divider,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pickerOptionText,
                            {
                              color: active ? theme.primary : theme.text,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                        >
                          {label}
                          {spd === 1.0 ? ' (Mặc định)' : ''}
                        </Text>
                        {active ? (
                          <Ionicons name="checkmark" size={18} color={theme.primary} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                : PICKER_FONT_SIZES.map((sz) => {
                    const active = Math.round(fontSize) === sz;
                    return (
                      <TouchableOpacity
                        key={`sz-${sz}`}
                        activeOpacity={0.75}
                        onPress={() => {
                          onSelectFontSize?.(sz);
                          setPickerTab(null);
                        }}
                        style={[
                          styles.pickerOption,
                          {
                            backgroundColor: active
                              ? theme.primaryMuted
                              : 'transparent',
                            borderColor: active
                              ? theme.primary + '55'
                              : theme.divider,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pickerOptionText,
                            {
                              color: active ? theme.primary : theme.text,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                        >
                          {sz}px{sz === 20 ? ' (Mặc định)' : ''}
                        </Text>
                        <Text
                          style={{
                            fontSize: Math.min(sz, 24),
                            color: active ? theme.primary : theme.textSecondary,
                          }}
                        >
                          あ漢
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Quick Navigation Menu (opened by long-pressing sentence counter 1/8) */}
      <Modal
        visible={navMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNavMenuVisible(false)}
      >
        <View style={[styles.pickerBackdrop, { backgroundColor: theme.backdrop }]}>
          <Pressable
            style={styles.pickerDismiss}
            onPress={() => setNavMenuVisible(false)}
          />
          <View
            style={[
              styles.pickerSheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
              },
            ]}
          >
            <View style={[styles.pickerHandle, { backgroundColor: theme.border }]} />
            <View style={styles.pickerHeaderRow}>
              <Text style={[styles.navMenuTitle, { color: theme.text }]}>
                Đi tới nhanh
              </Text>
              <TouchableOpacity
                onPress={() => setNavMenuVisible(false)}
                hitSlop={8}
                accessibilityLabel="Đóng menu"
              >
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.pickerList}
            >
              {(quickNavOptions ?? []).map((opt) => (
                <TouchableOpacity
                  key={opt.id}
                  activeOpacity={0.75}
                  onPress={() => {
                    setNavMenuVisible(false);
                    opt.onPress();
                  }}
                  style={[
                    styles.pickerOption,
                    { borderColor: theme.divider },
                  ]}
                >
                  <View style={styles.navOptionLeft}>
                    <Ionicons name={opt.icon} size={20} color={theme.primary} />
                    <Text style={[styles.pickerOptionText, { color: theme.text }]}>
                      {opt.label}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  playerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  playerMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  playerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 58,
  },
  sentenceCount: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  midPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  compactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  compactPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  smallControl: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playControl: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  pickerDismiss: {
    flex: 1,
  },
  pickerSheet: {
    maxHeight: '55%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  pickerHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  pickerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  pickerTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    flex: 1,
  },
  pickerTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  pickerTabText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  pickerList: {
    paddingHorizontal: spacing.lg,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  pickerOptionText: {
    fontSize: 15,
  },
  navMenuTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  navOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
});

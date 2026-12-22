import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { HighlightMode, TTSPlayerState } from '../../core';
import { radius, spacing, ThemeColors, TTS_SPEEDS } from '../theme';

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

interface TTSPlayerBarProps {
  theme: ThemeColors;
  playerState: TTSPlayerState;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
  onSelectRate: (rate: number) => void;
}

export function TTSPlayerBar({
  theme,
  playerState,
  onPlayPause,
  onPrev,
  onNext,
  onStop,
  onSelectRate,
}: TTSPlayerBarProps) {
  const { isPlaying, currentIndex, totalSentences, rate } = playerState;
  const hasSentences = totalSentences > 0;

  return (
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
        <View style={styles.playerLeft}>
          <Ionicons name="headset-outline" size={16} color={theme.primary} />
          <Text style={[styles.sentenceCount, { color: theme.textSecondary }]}>
            {hasSentences ? `Câu ${currentIndex + 1}/${totalSentences}` : '—'}
          </Text>
        </View>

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
            <Ionicons name="play-skip-back" size={18} color={theme.text} />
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
              size={22}
              color={theme.primaryText}
              style={!isPlaying ? { marginLeft: 2 } : undefined}
            />
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.7}
            disabled={!hasSentences || currentIndex >= totalSentences - 1}
            onPress={onNext}
            style={[
              styles.smallControl,
              {
                backgroundColor: theme.surfaceAlt,
                opacity:
                  !hasSentences || currentIndex >= totalSentences - 1 ? 0.4 : 1,
              },
            ]}
            accessibilityLabel="Câu tiếp"
          >
            <Ionicons name="play-skip-forward" size={18} color={theme.text} />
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
            <Ionicons name="stop" size={16} color={theme.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Speed selector row */}
      <View style={styles.speedRow}>
        <Text style={[styles.speedLabel, { color: theme.textMuted }]}>
          Tốc độ:
        </Text>
        <View style={styles.speedButtons}>
          {TTS_SPEEDS.map((spd) => {
            const active = Math.abs(rate - spd) < 0.03;
            return (
              <TouchableOpacity
                key={spd}
                activeOpacity={0.75}
                onPress={() => onSelectRate(spd)}
                style={[
                  styles.speedPill,
                  {
                    backgroundColor: active ? theme.primaryMuted : 'transparent',
                    borderColor: active ? theme.primary : theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.speedPillText,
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
    </View>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm + 2,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  playerMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  playerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 88,
  },
  sentenceCount: {
    fontSize: 13,
    fontWeight: '600',
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  smallControl: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playControl: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speedLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  speedButtons: {
    flexDirection: 'row',
    gap: 6,
  },
  speedPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  speedPillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});

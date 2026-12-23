import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { Article } from '../../core/types';
import {
  computeArticleLevelDistribution,
  radius,
  spacing,
  ThemeColors,
} from '../theme';

interface LevelDistributionBarProps {
  article: Article;
  theme: ThemeColors;
  compact?: boolean;
  hiddenLevels?: string[];
  onToggleLevel?: (levelKey: string) => void;
}

export const LevelDistributionBar = React.memo(function LevelDistributionBar({
  article,
  theme,
  compact = false,
  hiddenLevels,
  onToggleLevel,
}: LevelDistributionBarProps) {
  const distribution = useMemo(
    () => computeArticleLevelDistribution(article, theme),
    [article, theme]
  );

  const hiddenSet = useMemo(
    () => new Set(hiddenLevels ?? []),
    [hiddenLevels]
  );

  const visibleSegments = distribution.segments.filter(
    (seg) => seg.percentage > 0
  );

  if (visibleSegments.length === 0) {
    return null;
  }

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      {!compact && distribution.totalLeveled > 0 ? (
        <View style={styles.headerBlock}>
          <Text style={[styles.headerLabel, { color: theme.textMuted }]}>
            Phân bố từ vựng theo cấp độ ({distribution.totalLeveled} từ khác nhau)
          </Text>
          {onToggleLevel ? (
            <Text style={[styles.hintLabel, { color: theme.textMuted }]}>
              Chạm vào ô cấp độ để bật/tắt tô màu (áp dụng toàn app)
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Horizontal multi-segment color bar */}
      <View
        style={[
          styles.barTrack,
          {
            backgroundColor: theme.surfaceAlt,
          },
        ]}
      >
        {visibleSegments.map((seg, idx) => {
          const isHidden = hiddenSet.has(seg.level);
          return (
            <View
              key={seg.level}
              style={[
                styles.barSegment,
                {
                  flex: Math.max(seg.percentage, 0.5),
                  backgroundColor: seg.colors.bar,
                  marginLeft: idx === 0 ? 0 : 1.5,
                  opacity: isHidden ? 0.2 : 1,
                },
              ]}
            />
          );
        })}
      </View>

      {/* Interactive color-dot percentage chips */}
      <View style={[styles.legendRow, compact && styles.legendRowCompact]}>
        {visibleSegments.map((seg) => {
          const isHidden = hiddenSet.has(seg.level);
          const pctText = compact
            ? `${Math.round(seg.percentage)}%`
            : `${seg.percentage.toFixed(1)}%`;

          const chipContent = (
            <View
              style={[
                styles.chip,
                compact && styles.chipCompact,
                {
                  backgroundColor: isHidden ? theme.surfaceAlt : seg.colors.bg,
                  borderColor: isHidden ? theme.border : seg.colors.border,
                  opacity: isHidden ? 0.55 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: isHidden ? 'transparent' : seg.colors.bar,
                    borderColor: isHidden ? theme.textMuted : 'transparent',
                    borderWidth: isHidden ? 1.5 : 0,
                  },
                ]}
              />
              <Text
                style={[
                  styles.chipText,
                  compact && styles.chipTextCompact,
                  {
                    color: isHidden ? theme.textMuted : seg.colors.fg,
                    textDecorationLine: isHidden ? 'line-through' : 'none',
                  },
                ]}
              >
                {seg.label} {pctText}
              </Text>
            </View>
          );

          if (!onToggleLevel) {
            return <View key={seg.level}>{chipContent}</View>;
          }

          return (
            <TouchableOpacity
              key={seg.level}
              activeOpacity={0.7}
              hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
              onPress={(e) => {
                e.stopPropagation?.();
                onToggleLevel(seg.level);
              }}
              accessibilityLabel={`Bật tắt tô màu ${seg.label}`}
            >
              {chipContent}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
    marginTop: 2,
  },
  containerCompact: {
    gap: 6,
    marginTop: 2,
  },
  headerBlock: {
    gap: 2,
  },
  headerLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  hintLabel: {
    fontSize: 10.5,
    fontStyle: 'italic',
  },
  barTrack: {
    height: 8,
    width: '100%',
    borderRadius: radius.pill,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  barSegment: {
    height: '100%',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  legendRowCompact: {
    gap: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipCompact: {
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 15,
  },
  chipTextCompact: {
    fontSize: 10.5,
    lineHeight: 13,
  },
});

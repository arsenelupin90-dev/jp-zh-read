import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
}

export const LevelDistributionBar = React.memo(function LevelDistributionBar({
  article,
  theme,
  compact = false,
}: LevelDistributionBarProps) {
  const distribution = useMemo(
    () => computeArticleLevelDistribution(article, theme),
    [article, theme]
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
        <View style={styles.headerRow}>
          <Text style={[styles.headerLabel, { color: theme.textMuted }]}>
            Phân bố từ vựng theo cấp độ ({distribution.totalLeveled} từ khác nhau)
          </Text>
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
        {visibleSegments.map((seg, idx) => (
          <View
            key={seg.level}
            style={[
              styles.barSegment,
              {
                flex: Math.max(seg.percentage, 0.5),
                backgroundColor: seg.colors.bar,
                marginLeft: idx === 0 ? 0 : 1.5,
              },
            ]}
          />
        ))}
      </View>

      {/* Compact color-dot percentage chips */}
      <View style={[styles.legendRow, compact && styles.legendRowCompact]}>
        {visibleSegments.map((seg) => {
          const pctText = compact
            ? `${Math.round(seg.percentage)}%`
            : `${seg.percentage.toFixed(1)}%`;

          return (
            <View
              key={seg.level}
              style={[
                styles.chip,
                compact && styles.chipCompact,
                {
                  backgroundColor: seg.colors.bg,
                  borderColor: seg.colors.border,
                },
              ]}
            >
              <View
                style={[styles.dot, { backgroundColor: seg.colors.bar }]}
              />
              <Text
                style={[
                  styles.chipText,
                  compact && styles.chipTextCompact,
                  { color: seg.colors.fg },
                ]}
              >
                {seg.level} {pctText}
              </Text>
            </View>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLabel: {
    fontSize: 11.5,
    fontWeight: '600',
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

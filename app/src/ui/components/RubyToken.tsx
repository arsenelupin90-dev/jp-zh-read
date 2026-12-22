import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { HighlightMode, Token, WordStatus } from '../../core';
import {
  getLevelBadgeColors,
  getStatusBadgeColors,
  radius,
  ThemeColors,
  typography,
} from '../theme';

interface RubyTokenProps {
  token: Token;
  theme: ThemeColors;
  showRuby: boolean;
  highlightMode: HighlightMode;
  status: WordStatus;
  selected?: boolean;
  fontSize?: number;
  onPress?: (token: Token) => void;
}

function shouldShowRubyForToken(token: Token): boolean {
  if (token.p || !token.r || !token.r.trim()) return false;
  // Don't redundantly display identical hiragana above pure kana words
  if (token.s.trim() === token.r.trim()) return false;
  return true;
}

export const RubyToken = React.memo(function RubyToken({
  token,
  theme,
  showRuby,
  highlightMode,
  status,
  selected = false,
  fontSize = typography.readerToken.fontSize,
  onPress,
}: RubyTokenProps) {
  const isInteractive = !token.p && Boolean(token.s.trim());
  const rubyVisible = showRuby && shouldShowRubyForToken(token);

  let bgColor: string | undefined;
  let underlineColor: string | undefined;

  if (selected) {
    bgColor = theme.primaryMuted;
    underlineColor = theme.primary;
  } else if (isInteractive) {
    if (highlightMode === 'level' && token.lvl) {
      const colors = getLevelBadgeColors(theme, token.lvl);
      bgColor = colors.highlightBg;
      underlineColor = colors.fg;
    } else if (highlightMode === 'status') {
      if (status !== 'known') {
        const colors = getStatusBadgeColors(theme, status);
        bgColor = colors.highlightBg;
        underlineColor = colors.fg;
      }
    }
  }

  const content = (
    <View
      style={[
        styles.wrapper,
        bgColor ? { backgroundColor: bgColor } : undefined,
        underlineColor
          ? {
              borderBottomWidth: selected ? 2 : 1.5,
              borderBottomColor: underlineColor,
            }
          : undefined,
      ]}
    >
      {showRuby ? (
        <Text
          numberOfLines={1}
          style={[
            styles.ruby,
            {
              color: theme.rubyText,
              opacity: rubyVisible ? 1 : 0,
            },
          ]}
        >
          {rubyVisible ? token.r : ' '}
        </Text>
      ) : null}
      <Text
        style={[
          styles.surface,
          {
            color: theme.text,
            fontSize,
            lineHeight: Math.round(fontSize * 1.38),
          },
        ]}
      >
        {token.s}
      </Text>
    </View>
  );

  if (!isInteractive || !onPress) {
    return content;
  }

  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={() => onPress(token)}
      hitSlop={{ top: 4, bottom: 4, left: 1, right: 1 }}
    >
      {content}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 1.5,
    paddingTop: 1,
    paddingBottom: 1,
    marginRight: 1,
    marginBottom: 4,
    borderRadius: radius.xs,
  },
  ruby: {
    ...typography.readerRuby,
    fontSize: 10,
    lineHeight: 13,
    textAlign: 'center',
  },
  surface: {
    ...typography.readerToken,
    textAlign: 'center',
  },
});

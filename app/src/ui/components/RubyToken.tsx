import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { HighlightMode, Sentence, Token, WordStatus } from '../../core';
import {
  getLevelBadgeColors,
  isNonLevelWordToken,
  radius,
  ThemeColors,
  typography,
} from '../theme';

const HIT_SLOP = { top: 4, bottom: 4, left: 1, right: 1 } as const;

interface RubyTokenProps {
  token: Token;
  theme: ThemeColors;
  showRuby: boolean;
  highlightMode: HighlightMode;
  hiddenLevels?: ReadonlySet<string>;
  status?: WordStatus;
  selected?: boolean;
  fontSize?: number;
  onPress?: (token: Token) => void;
  onLongPress?: (token: Token) => void;
  tokenKey?: string;
  sentence?: Sentence;
  sentenceGlobalIndex?: number;
  paraListIdx?: number;
  sentIdx?: number;
  tokIdx?: number;
  onPressToken?: (
    token: Token,
    sentence: Sentence,
    tokenKey: string,
    paraListIdx: number,
    sentIdx: number,
    tokIdx: number
  ) => void;
  onLongPressSentence?: (sentence: Sentence, globalIdx: number) => void;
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
  hiddenLevels,
  selected = false,
  fontSize = typography.readerToken.fontSize,
  onPress,
  onLongPress,
  tokenKey,
  sentence,
  sentenceGlobalIndex,
  paraListIdx,
  sentIdx,
  tokIdx,
  onPressToken,
  onLongPressSentence,
}: RubyTokenProps) {
  const isInteractive = !token.p && Boolean(token.s.trim());
  const lineHeight = Math.round(fontSize * 1.38);

  // Fast path: non-interactive punctuation renders as a single lightweight Text node
  if (!isInteractive) {
    return (
      <Text
        style={[
          styles.punctSurface,
          {
            color: theme.text,
            fontSize,
            lineHeight,
          },
        ]}
      >
        {token.s}
      </Text>
    );
  }

  const rubyVisible = showRuby && shouldShowRubyForToken(token);

  let bgColor: string | undefined;
  let underlineColor: string | undefined;
  let underlineWidth = 1.5;

  if (selected) {
    bgColor = theme.primaryMuted;
    underlineColor = theme.primary;
    underlineWidth = 2;
  } else if (highlightMode === 'level') {
    if (token.lvl) {
      if (!hiddenLevels?.has(token.lvl)) {
        const colors = getLevelBadgeColors(theme, token.lvl);
        bgColor = colors.highlightBg;
        underlineColor = colors.bar;
        underlineWidth = 1.5;
      }
    } else if (isNonLevelWordToken(token)) {
      if (!hiddenLevels?.has('other')) {
        // Non-HSK / non-JLPT words (proper nouns, concepts): underline only by default
        underlineColor = theme.levels.other.bar;
        underlineWidth = 1.8;
      }
    }
  }

  const hasPressHandler = Boolean(onPressToken && sentence && tokenKey !== undefined) || Boolean(onPress);
  const hasLongPressHandler =
    Boolean(onLongPressSentence && sentence && sentenceGlobalIndex !== undefined) ||
    Boolean(onLongPress);

  const handlePress = hasPressHandler
    ? () => {
        if (
          onPressToken &&
          sentence &&
          tokenKey !== undefined &&
          paraListIdx !== undefined &&
          sentIdx !== undefined &&
          tokIdx !== undefined
        ) {
          onPressToken(token, sentence, tokenKey, paraListIdx, sentIdx, tokIdx);
        } else if (onPress) {
          onPress(token);
        }
      }
    : undefined;

  const handleLongPress = hasLongPressHandler
    ? () => {
        if (
          onLongPressSentence &&
          sentence &&
          sentenceGlobalIndex !== undefined
        ) {
          onLongPressSentence(sentence, sentenceGlobalIndex);
        } else if (onLongPress) {
          onLongPress(token);
        }
      }
    : undefined;

  const content = (
    <View
      style={[
        styles.wrapper,
        bgColor ? { backgroundColor: bgColor } : undefined,
        underlineColor
          ? {
              borderBottomWidth: underlineWidth,
              borderBottomColor: underlineColor,
            }
          : undefined,
      ]}
    >
      {rubyVisible ? (
        <Text
          numberOfLines={1}
          style={[
            styles.ruby,
            {
              color: theme.rubyText,
            },
          ]}
        >
          {token.r}
        </Text>
      ) : null}
      <Text
        style={[
          styles.surface,
          {
            color: theme.text,
            fontSize,
            lineHeight,
          },
        ]}
      >
        {token.s}
      </Text>
    </View>
  );

  if (!hasPressHandler && !hasLongPressHandler) {
    return content;
  }

  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={handlePress}
      onLongPress={handleLongPress}
      delayLongPress={320}
      hitSlop={HIT_SLOP}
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
  punctSurface: {
    ...typography.readerToken,
    paddingHorizontal: 0.5,
    paddingBottom: 1,
    marginRight: 1,
    marginBottom: 4,
    textAlign: 'center',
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

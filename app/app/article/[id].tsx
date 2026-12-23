import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Ionicons } from '@expo/vector-icons';
import {
  Article,
  Deck,
  HighlightMode,
  Sentence,
  SentenceTTSPlayer,
  Token,
  TTSPlayerState,
  VocabEntry,
} from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { LevelDistributionBar } from '../../src/ui/components/LevelDistributionBar';
import { RubyToken } from '../../src/ui/components/RubyToken';
import { TTSPlayerBar } from '../../src/ui/components/ReaderControlsBar';
import {
  WordPopupContext,
  WordPopupModal,
} from '../../src/ui/components/WordPopupModal';
import {
  computeArticleLevelDistribution,
  formatPublishedDate,
  getLevelBadgeColors,
  getScriptLabel,
  radius,
  spacing,
  typography,
} from '../../src/ui/theme';

const DEFAULT_FONT_SIZE = 20;

interface FlattenedSentence {
  globalIndex: number;
  paragraphIndex: number;
  sentence: Sentence;
}

export default function ArticleReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    repo,
    theme,
    settings,
    setWordStatus,
    bumpDataVersion,
  } = useApp();

  const [article, setArticle] = useState<Article | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Reader display defaults from Settings
  const showRuby = settings.showFuriganaPinyin;
  const highlightMode: HighlightMode =
    settings.highlightMode === 'off' ? 'off' : 'level';
  const showAllTranslations = settings.showTranslations;
  const currentFontSize = DEFAULT_FONT_SIZE;

  // Per-paragraph & per-sentence manual overrides
  const [expandedParagraphs, setExpandedParagraphs] = useState<
    Record<number, boolean>
  >({});
  const [expandedSentences, setExpandedSentences] = useState<
    Record<number, boolean>
  >({});

  // Word popup state
  const [popupCtx, setPopupCtx] = useState<WordPopupContext | null>(null);
  const [selectedTokenKey, setSelectedTokenKey] = useState<string | null>(null);

  // Offline TTS player state
  const playerRef = useRef<SentenceTTSPlayer | null>(null);
  if (!playerRef.current) {
    playerRef.current = new SentenceTTSPlayer();
  }
  const [ttsState, setTtsState] = useState<TTSPlayerState>({
    isPlaying: false,
    isPaused: false,
    currentIndex: 0,
    totalSentences: 0,
    rate: settings.defaultTtsRate,
  });
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(
    null
  );

  // Flatten sentences for TTS playback & indexing
  const flattened = useMemo<FlattenedSentence[]>(() => {
    if (!article) return [];
    const list: FlattenedSentence[] = [];
    let g = 0;
    for (const p of article.paragraphs) {
      for (const s of p.sentences) {
        list.push({ globalIndex: g, paragraphIndex: p.index, sentence: s });
        g += 1;
      }
    }
    return list;
  }, [article]);

  // Map (paragraphIndex, sentenceIndex) -> globalIndex
  const sentenceIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of flattened) {
      map.set(`${item.paragraphIndex}:${item.sentence.index}`, item.globalIndex);
    }
    return map;
  }, [flattened]);

  const distribution = useMemo(
    () => (article ? computeArticleLevelDistribution(article, theme) : null),
    [article, theme]
  );

  useEffect(() => {
    let active = true;
    if (!repo || !id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    Promise.all([repo.getArticleById(String(id)), repo.getDecks()])
      .then(([art, deckList]) => {
        if (!active) return;
        setArticle(art);
        setDecks(deckList);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo, id]);

  // Configure TTS player when article loads
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !article || flattened.length === 0) return;

    player.configure(
      flattened.map((item) => item.sentence.text),
      article.script,
      {
        rate: settings.defaultTtsRate,
        onSentenceChange: (idx) => {
          setActiveSentenceIdx(idx);
        },
        onStateChange: (state) => {
          setTtsState(state);
          if (!state.isPlaying && !state.isPaused && state.currentIndex === 0) {
            setActiveSentenceIdx(null);
          }
        },
        onComplete: () => {
          setActiveSentenceIdx(null);
        },
      }
    );

    return () => {
      player.stop();
    };
  }, [article, flattened, settings.defaultTtsRate]);

  // Stop TTS on unmount
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      player?.stop();
    };
  }, []);

  const handleToggleParagraphTranslation = (pIndex: number) => {
    setExpandedParagraphs((prev) => {
      const current = prev[pIndex] ?? showAllTranslations;
      return { ...prev, [pIndex]: !current };
    });
  };

  const handleToggleSentenceTranslation = (globalIdx: number) => {
    setExpandedSentences((prev) => ({
      ...prev,
      [globalIdx]: !prev[globalIdx],
    }));
  };

  const handleTapToken = useCallback(
    async (
      token: Token,
      sentence: Sentence,
      tokenKey: string
    ) => {
      if (!article || !repo || token.p) return;
      setSelectedTokenKey(tokenKey);

      let vocab: VocabEntry | null = null;
      const vid = token.vid;
      if (vid) {
        const fetched = await repo.getVocabById(vid);
        if (fetched) {
          vocab = fetched;
        }
      }

      setPopupCtx({
        token,
        vocabId: vid,
        vocab,
        language: article.language,
        script: article.script,
        sentenceText: sentence.text,
        sentenceTranslationVi: sentence.translation_vi,
        articleId: article.id,
        articleTitle: `${article.source_name} — ${article.title}`,
      });
    },
    [article, repo]
  );

  const handleAddToDeck = async (
    deckId: string,
    ctx: WordPopupContext
  ): Promise<boolean> => {
    if (!repo) return false;

    if (ctx.vocab && ctx.vocabId) {
      await repo.createCardFromVocab(deckId, ctx.vocabId, ctx.vocab, {
        script: ctx.script,
        frontWord: ctx.token?.s || ctx.vocab.lemma,
        exampleSentence: ctx.sentenceText,
        exampleTranslationVi: ctx.sentenceTranslationVi,
        sourceArticleId: ctx.articleId,
        sourceArticleTitle: ctx.articleTitle,
      });
    } else if (ctx.token) {
      await repo.createCard({
        deckId,
        vocabId: ctx.vocabId ?? null,
        language: ctx.language,
        script: ctx.script,
        frontWord: ctx.token.s,
        reading: ctx.token.r,
        level: ctx.token.lvl,
        exampleSentence: ctx.sentenceText,
        exampleTranslationVi: ctx.sentenceTranslationVi,
        sourceArticleId: ctx.articleId,
        sourceArticleTitle: ctx.articleTitle,
      });
      if (ctx.vocabId) {
        await setWordStatus(ctx.vocabId, 'learning');
      }
    } else {
      return false;
    }

    bumpDataVersion();
    return true;
  };

  const handlePlayPause = () => {
    const player = playerRef.current;
    if (!player) return;
    if (ttsState.isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  };

  const handleSentenceJumpPlay = (globalIdx: number) => {
    const player = playerRef.current;
    if (!player) return;
    player.jumpTo(globalIdx, true);
  };

  const handleToggleRead = async () => {
    if (!repo || !article) return;
    const nextRead = !article.is_read;
    const readAt = nextRead ? Date.now() : null;
    setArticle((prev) =>
      prev ? { ...prev, is_read: nextRead, read_at: readAt } : prev
    );
    await repo.setArticleRead(article.id, nextRead);
    bumpDataVersion();
  };

  if (loading) {
    return (
      <View
        style={[styles.centered, { backgroundColor: theme.readerBackground }]}
      >
        <JsStack.Screen options={{ title: 'Đọc báo' }} />
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Đọc báo' }} />
        <EmptyState
          theme={theme}
          icon="alert-circle-outline"
          title="Không thể mở bài báo"
          subtitle={loadError}
        />
      </View>
    );
  }

  if (!article) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Đọc báo' }} />
        <EmptyState
          theme={theme}
          icon="document-text-outline"
          title="Không tìm thấy bài báo"
          subtitle="Bài báo này có thể đã bị xóa khỏi bộ nhớ offline."
        />
      </View>
    );
  }

  const scriptColors = theme.scripts[article.script] ?? theme.scripts.ja;
  const dominantLevel = distribution?.dominant ?? null;
  const levelColors = getLevelBadgeColors(theme, dominantLevel);

  return (
    <View
      style={[styles.container, { backgroundColor: theme.readerBackground }]}
    >
      <JsStack.Screen
        options={{
          title: article.source_name,
          headerRight: () => (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => void handleToggleRead()}
              hitSlop={8}
              style={{ marginRight: 4 }}
              accessibilityLabel={
                article.is_read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'
              }
            >
              <Ionicons
                name={
                  article.is_read
                    ? 'checkmark-circle'
                    : 'checkmark-circle-outline'
                }
                size={24}
                color={article.is_read ? theme.success : theme.textMuted}
              />
            </TouchableOpacity>
          ),
        }}
      />

      {/* Article Body */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Article Header */}
        <View style={styles.articleHeader}>
          <View style={styles.metaBadges}>
            <Badge
              label={article.source_name}
              bg={theme.surfaceAlt}
              fg={theme.text}
            />
            <Badge
              label={getScriptLabel(article.script)}
              bg={scriptColors.bg}
              fg={scriptColors.fg}
              border={scriptColors.border}
            />
            {dominantLevel ? (
              <Badge
                label={String(dominantLevel)}
                bg={levelColors.bg}
                fg={levelColors.fg}
                border={levelColors.border}
              />
            ) : null}
            <Text style={[styles.dateText, { color: theme.textMuted }]}>
              {formatPublishedDate(article.published_at)}
            </Text>
          </View>

          <Text style={[styles.titleOriginal, { color: theme.text }]}>
            {article.title}
          </Text>
          {article.title_vi ? (
            <Text style={[styles.titleVi, { color: theme.textSecondary }]}>
              {article.title_vi}
            </Text>
          ) : null}

          <LevelDistributionBar article={article} theme={theme} />

          <Text style={[styles.tipText, { color: theme.textMuted }]}>
            Chạm vào từ bất kỳ để tra nghĩa, Hán-Việt & lưu Flashcard.
          </Text>
        </View>

        {/* Paragraphs */}
        <View style={styles.paragraphsWrap}>
          {article.paragraphs.map((para) => {
            const paraTransOpen =
              expandedParagraphs[para.index] ?? showAllTranslations;

            return (
              <View
                key={`p-${para.index}`}
                style={[
                  styles.paragraphCard,
                  {
                    backgroundColor: theme.readerSurface,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              >
                {/* Sentences in paragraph */}
                <View style={styles.sentencesCol}>
                  {para.sentences.map((sent) => {
                    const gIdx =
                      sentenceIndexMap.get(`${para.index}:${sent.index}`) ?? 0;
                    const isActiveTts = activeSentenceIdx === gIdx;
                    const sentTransOpen = Boolean(expandedSentences[gIdx]);

                    return (
                      <View
                        key={`s-${para.index}-${sent.index}`}
                        style={[
                          styles.sentenceBlock,
                          isActiveTts && {
                            backgroundColor: theme.activeSentenceBg,
                            borderLeftColor: theme.activeSentenceBorder,
                            borderLeftWidth: 3,
                            paddingLeft: spacing.sm,
                          },
                        ]}
                      >
                        <View style={styles.tokensFlow}>
                          {sent.tokens.map((tok, tIdx) => {
                            const tokenKey = `${para.index}:${sent.index}:${tIdx}`;
                            return (
                              <RubyToken
                                key={tokenKey}
                                token={tok}
                                theme={theme}
                                showRuby={showRuby}
                                highlightMode={highlightMode}
                                selected={selectedTokenKey === tokenKey}
                                fontSize={currentFontSize}
                                onPress={(t) =>
                                  void handleTapToken(t, sent, tokenKey)
                                }
                              />
                            );
                          })}
                        </View>

                        {/* Per-sentence mini toolbar (listen from here / toggle sentence translation) */}
                        <View style={styles.sentenceMiniBar}>
                          <TouchableOpacity
                            onPress={() => handleSentenceJumpPlay(gIdx)}
                            style={styles.miniAction}
                            hitSlop={6}
                          >
                            <Ionicons
                              name={
                                isActiveTts && ttsState.isPlaying
                                  ? 'volume-high'
                                  : 'play-circle-outline'
                              }
                              size={15}
                              color={
                                isActiveTts ? theme.primary : theme.textMuted
                              }
                            />
                            <Text
                              style={[
                                styles.miniActionText,
                                {
                                  color: isActiveTts
                                    ? theme.primary
                                    : theme.textMuted,
                                },
                              ]}
                            >
                              Nghe câu
                            </Text>
                          </TouchableOpacity>

                          {sent.translation_vi ? (
                            <TouchableOpacity
                              onPress={() =>
                                handleToggleSentenceTranslation(gIdx)
                              }
                              style={styles.miniAction}
                              hitSlop={6}
                            >
                              <Ionicons
                                name={
                                  sentTransOpen
                                    ? 'chevron-up'
                                    : 'language-outline'
                                }
                                size={14}
                                color={theme.textMuted}
                              />
                              <Text
                                style={[
                                  styles.miniActionText,
                                  { color: theme.textMuted },
                                ]}
                              >
                                {sentTransOpen ? 'Ẩn dịch câu' : 'Dịch câu'}
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>

                        {/* Per-sentence translation */}
                        {sentTransOpen && sent.translation_vi ? (
                          <Text
                            style={[
                              styles.sentTranslation,
                              {
                                color: theme.textSecondary,
                                backgroundColor: theme.surfaceAlt,
                              },
                            ]}
                          >
                            {sent.translation_vi}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>

                {/* Paragraph-level Vietnamese translation toggle */}
                {para.translation_vi ? (
                  <View
                    style={[
                      styles.paraFooter,
                      { borderTopColor: theme.divider },
                    ]}
                  >
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() =>
                        handleToggleParagraphTranslation(para.index)
                      }
                      style={styles.paraToggleBtn}
                    >
                      <Ionicons
                        name={
                          paraTransOpen ? 'eye-off-outline' : 'language-outline'
                        }
                        size={15}
                        color={theme.primary}
                      />
                      <Text
                        style={[
                          styles.paraToggleText,
                          { color: theme.primary },
                        ]}
                      >
                        {paraTransOpen
                          ? 'Ẩn bản dịch đoạn'
                          : 'Xem bản dịch đoạn (Tiếng Việt)'}
                      </Text>
                    </TouchableOpacity>

                    {paraTransOpen ? (
                      <Text
                        style={[
                          styles.paraTranslation,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {para.translation_vi}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {/* Bottom mark-as-read button */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void handleToggleRead()}
          style={[
            styles.markReadBtn,
            {
              backgroundColor: article.is_read
                ? theme.successBg
                : theme.surfaceAlt,
              borderColor: article.is_read
                ? theme.success + '66'
                : theme.border,
            },
          ]}
        >
          <Ionicons
            name={
              article.is_read ? 'checkmark-circle' : 'checkmark-circle-outline'
            }
            size={20}
            color={article.is_read ? theme.success : theme.textSecondary}
          />
          <Text
            style={[
              styles.markReadText,
              {
                color: article.is_read ? theme.success : theme.text,
              },
            ]}
          >
            {article.is_read ? 'Đã đọc bài này' : 'Đánh dấu đã đọc'}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Bottom Offline TTS Player */}
      <TTSPlayerBar
        theme={theme}
        playerState={ttsState}
        onPlayPause={handlePlayPause}
        onPrev={() => playerRef.current?.prev()}
        onNext={() => playerRef.current?.next()}
        onStop={() => {
          playerRef.current?.stop();
          setActiveSentenceIdx(null);
        }}
        onSelectRate={(rate) => playerRef.current?.setRate(rate)}
      />

      {/* Word Dictionary Popup */}
      <WordPopupModal
        visible={Boolean(popupCtx)}
        context={popupCtx}
        theme={theme}
        ttsRate={ttsState.rate}
        showHanViet={settings.showHanViet}
        decks={decks}
        onClose={() => {
          setPopupCtx(null);
          setSelectedTokenKey(null);
        }}
        onAddToDeck={handleAddToDeck}
        hasCardInDeck={
          repo
            ? (deckId, vocabId) => repo.hasCardForWord(deckId, vocabId)
            : undefined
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  articleHeader: {
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  metaBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  dateText: {
    fontSize: 12,
    fontWeight: '500',
    marginLeft: 2,
  },
  titleOriginal: {
    fontSize: 23,
    lineHeight: 33,
    fontWeight: '700',
  },
  titleVi: {
    fontSize: 15.5,
    lineHeight: 23,
    fontWeight: '500',
  },
  tipText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  paragraphsWrap: {
    gap: spacing.md,
  },
  paragraphCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md + 2,
    gap: spacing.md,
  },
  sentencesCol: {
    gap: spacing.md,
  },
  sentenceBlock: {
    borderRadius: radius.sm,
    paddingVertical: 3,
    paddingHorizontal: 2,
    gap: 4,
  },
  tokensFlow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
  },
  sentenceMiniBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    marginTop: 2,
  },
  miniAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  miniActionText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  sentTranslation: {
    fontSize: 13.5,
    lineHeight: 20,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.sm,
    marginTop: 2,
  },
  paraFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  paraToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  paraToggleText: {
    fontSize: 13,
    fontWeight: '600',
  },
  paraTranslation: {
    ...typography.readerTranslation,
  },
  markReadBtn: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  markReadText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
});

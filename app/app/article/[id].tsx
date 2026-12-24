import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  ListRenderItemInfo,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewToken,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Ionicons } from '@expo/vector-icons';
import {
  analyzeSentenceWithGemini,
  Article,
  BookWithProgress,
  buildOfflineSentenceAnalysis,
  Deck,
  HighlightMode,
  makeSentenceAnalysisKey,
  Paragraph,
  Sentence,
  SentenceAnalysis,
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
  SentenceAnalysisModal,
  SentenceAnalysisTarget,
} from '../../src/ui/components/SentenceAnalysisModal';
import {
  WordPopupContext,
  WordPopupModal,
} from '../../src/ui/components/WordPopupModal';
import {
  formatPublishedDate,
  getScriptLabel,
  radius,
  spacing,
} from '../../src/ui/theme';

const DEFAULT_FONT_SIZE = 20;

interface FlattenedSentence {
  globalIndex: number;
  paragraphIndex: number;
  paragraphListIndex: number;
  sentence: Sentence;
}

interface InteractiveTokenItem {
  token: Token;
  sentence: Sentence;
  tokenKey: string;
}

type ReaderListItem =
  | { kind: 'paragraph'; paragraph: Paragraph; listIndex: number }
  | { kind: 'footer'; id: '__footer__' };

const ParaSeparator = () => <View style={styles.paraGap} />;

export default function ArticleReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const {
    repo,
    theme,
    settings,
    toggleHighlightLevel,
    setWordStatus,
    bumpDataVersion,
  } = useApp();

  const hiddenLevelsSet = useMemo(
    () => new Set(settings.hiddenHighlightLevels ?? []),
    [settings.hiddenHighlightLevels]
  );

  const [article, setArticle] = useState<Article | null>(null);
  const [bookInfo, setBookInfo] = useState<BookWithProgress | null>(null);
  const [bookChapters, setBookChapters] = useState<Article[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Reader display defaults from Settings
  const showRuby = settings.showFuriganaPinyin;
  const highlightMode: HighlightMode =
    settings.highlightMode === 'off' ? 'off' : 'level';
  const currentFontSize = DEFAULT_FONT_SIZE;

  // Title manual translation toggle (news only, collapsed by default)
  const [titleTransOpen, setTitleTransOpen] = useState(false);

  // Virtualized FlatList ref & silent book progress tracking / restore refs
  const listRef = useRef<FlatList<ReaderListItem>>(null);
  const lastSavedParaRef = useRef<number>(-1);
  const lastSaveTimeRef = useRef<number>(0);
  const latestVisibleParaRef = useRef<number>(-1);
  const restoreTargetRef = useRef<number | null>(null);
  const isRestoringRef = useRef<boolean>(false);
  const restoreAttemptsRef = useRef<number>(0);
  const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreDoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const articleRef = useRef<Article | null>(null);
  const repoRef = useRef(repo);
  const bumpRef = useRef(bumpDataVersion);
  articleRef.current = article;
  repoRef.current = repo;
  bumpRef.current = bumpDataVersion;

  // Word popup state
  const [popupCtx, setPopupCtx] = useState<WordPopupContext | null>(null);
  const [selectedTokenKey, setSelectedTokenKey] = useState<string | null>(null);

  // Hybrid sentence analysis modal state
  const [analysisTarget, setAnalysisTarget] =
    useState<SentenceAnalysisTarget | null>(null);
  const [analysisData, setAnalysisData] = useState<SentenceAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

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
  const ttsIsPlayingRef = useRef<boolean>(false);
  ttsIsPlayingRef.current = ttsState.isPlaying;

  // Discriminated union list items (footer lives inside data to prevent premature mounting)
  const readerItems = useMemo<ReaderListItem[]>(() => {
    if (!article) return [];
    const items: ReaderListItem[] = article.paragraphs.map(
      (paragraph, listIndex) => ({
        kind: 'paragraph',
        paragraph,
        listIndex,
      })
    );
    items.push({ kind: 'footer', id: '__footer__' });
    return items;
  }, [article]);

  // Flatten sentences for TTS playback & indexing
  const flattened = useMemo<FlattenedSentence[]>(() => {
    if (!article) return [];
    const list: FlattenedSentence[] = [];
    let g = 0;
    article.paragraphs.forEach((p, listIdx) => {
      for (const s of p.sentences) {
        list.push({
          globalIndex: g,
          paragraphIndex: p.index,
          paragraphListIndex: listIdx,
          sentence: s,
        });
        g += 1;
      }
    });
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

  // Map paragraphListIndex -> globalIndex of its first sentence
  const paraFirstSentenceMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of flattened) {
      if (!map.has(item.paragraphListIndex)) {
        map.set(item.paragraphListIndex, item.globalIndex);
      }
    }
    return map;
  }, [flattened]);

  const paraFirstSentenceMapRef = useRef<Map<number, number>>(new Map());
  paraFirstSentenceMapRef.current = paraFirstSentenceMap;

  // Flat list of interactive (non-punctuation) tokens in article reading order
  const interactiveTokens = useMemo<InteractiveTokenItem[]>(() => {
    if (!article) return [];
    const list: InteractiveTokenItem[] = [];
    for (const para of article.paragraphs) {
      for (const sent of para.sentences) {
        sent.tokens.forEach((tok, tIdx) => {
          if (!tok.p && tok.s.trim()) {
            list.push({
              token: tok,
              sentence: sent,
              tokenKey: `${para.index}:${sent.index}:${tIdx}`,
            });
          }
        });
      }
    }
    return list;
  }, [article]);

  const selectedTokenIndex = useMemo(() => {
    if (!selectedTokenKey) return -1;
    return interactiveTokens.findIndex(
      (item) => item.tokenKey === selectedTokenKey
    );
  }, [interactiveTokens, selectedTokenKey]);

  const currentChapterPos = useMemo(() => {
    if (!article?.book_id || bookChapters.length === 0) return -1;
    return bookChapters.findIndex((c) => c.id === article.id);
  }, [article, bookChapters]);

  const prevChapter =
    currentChapterPos > 0 ? bookChapters[currentChapterPos - 1] : null;
  const nextChapter =
    currentChapterPos >= 0 && currentChapterPos < bookChapters.length - 1
      ? bookChapters[currentChapterPos + 1]
      : null;

  const clearRestoreTimers = useCallback(() => {
    if (restoreTimerRef.current) {
      clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
    if (restoreDoneTimerRef.current) {
      clearTimeout(restoreDoneTimerRef.current);
      restoreDoneTimerRef.current = null;
    }
  }, []);

  const persistBookProgress = useCallback(
    (paraIdx: number, shouldBump: boolean = false) => {
      const currentArticle = articleRef.current;
      const currentRepo = repoRef.current;
      if (!currentArticle?.book_id || !currentRepo) return;
      if (isRestoringRef.current || paraIdx < 0) return;
      if (paraIdx === lastSavedParaRef.current && !shouldBump) return;

      lastSavedParaRef.current = paraIdx;
      lastSaveTimeRef.current = Date.now();
      void currentRepo
        .updateBookProgress(currentArticle.book_id, currentArticle.id, paraIdx)
        .then(() => {
          if (shouldBump) {
            bumpRef.current();
          }
        })
        .catch(() => {
          // Non-fatal progress save failure
        });
    },
    []
  );

  useEffect(() => {
    let active = true;
    clearRestoreTimers();
    setTitleTransOpen(false);
    setPopupCtx(null);
    setSelectedTokenKey(null);
    setAnalysisTarget(null);
    setAnalysisData(null);
    setAiError(null);
    setAiLoading(false);
    setBookInfo(null);
    setBookChapters([]);
    lastSavedParaRef.current = -1;
    lastSaveTimeRef.current = 0;
    latestVisibleParaRef.current = -1;
    restoreTargetRef.current = null;
    isRestoringRef.current = false;
    restoreAttemptsRef.current = 0;

    if (!repo || !id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);

    Promise.all([repo.getArticleById(String(id)), repo.getDecks()])
      .then(async ([art, deckList]) => {
        if (!active) return;

        if (art?.book_id) {
          const [book, chapters] = await Promise.all([
            repo.getBookById(art.book_id),
            repo.getBookChapters(art.book_id),
          ]);
          if (!active) return;

          const isSameChapter = book?.last_chapter_id === art.id;
          const savedPara = isSameChapter ? (book?.last_paragraph_index ?? 0) : 0;
          const clampedTarget =
            savedPara > 0
              ? Math.min(savedPara, Math.max(0, art.paragraphs.length - 1))
              : 0;

          // Arm restore refs BEFORE setArticle renders the FlatList
          if (isSameChapter && clampedTarget > 0) {
            restoreTargetRef.current = clampedTarget;
            isRestoringRef.current = true;
            restoreAttemptsRef.current = 0;
            lastSavedParaRef.current = clampedTarget;
            latestVisibleParaRef.current = clampedTarget;
            lastSaveTimeRef.current = Date.now();
          } else {
            restoreTargetRef.current = null;
            isRestoringRef.current = false;
            restoreAttemptsRef.current = 0;
            lastSavedParaRef.current = 0;
            latestVisibleParaRef.current = 0;
            lastSaveTimeRef.current = Date.now();
            if (!isSameChapter) {
              await repo.updateBookProgress(art.book_id, art.id, 0);
              bumpDataVersion();
            }
          }

          setBookInfo(book);
          setBookChapters(chapters);
          setDecks(deckList);
          setArticle(art);
        } else {
          setDecks(deckList);
          setArticle(art);
        }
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
      clearRestoreTimers();
    };
  }, [repo, id, bumpDataVersion, clearRestoreTimers]);

  // Configure TTS player when article loads
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !article || flattened.length === 0) return;

    const initialSentIdx =
      restoreTargetRef.current !== null
        ? (paraFirstSentenceMap.get(restoreTargetRef.current) ?? 0)
        : 0;

    player.configure(
      flattened.map((item) => item.sentence.text),
      article.script,
      {
        startIndex: initialSentIdx,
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
  }, [article, flattened, paraFirstSentenceMap, settings.defaultTtsRate]);

  // Finish reading-position restore once FlatList mounts the loaded chapter
  useEffect(() => {
    if (
      loading ||
      !article ||
      !isRestoringRef.current ||
      restoreTargetRef.current === null
    ) {
      return;
    }
    const targetIdx = restoreTargetRef.current;
    const raf = requestAnimationFrame(() => {
      if (!isRestoringRef.current || restoreTargetRef.current === null) return;
      try {
        listRef.current?.scrollToIndex({
          index: targetIdx,
          animated: false,
          viewPosition: 0,
        });
      } catch {
        // onScrollToIndexFailed handles retry
      }
      if (restoreDoneTimerRef.current) {
        clearTimeout(restoreDoneTimerRef.current);
      }
      restoreDoneTimerRef.current = setTimeout(() => {
        if (!isRestoringRef.current || restoreTargetRef.current !== targetIdx) {
          return;
        }
        isRestoringRef.current = false;
        restoreTargetRef.current = null;
        latestVisibleParaRef.current = targetIdx;
        const firstSentIdx = paraFirstSentenceMapRef.current.get(targetIdx);
        if (firstSentIdx !== undefined && !ttsIsPlayingRef.current) {
          playerRef.current?.syncVisibleIndex(firstSentIdx);
        }
      }, 180);
    });

    return () => {
      cancelAnimationFrame(raf);
    };
  }, [loading, article]);

  // Persist book progress on app background/inactive
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (!isRestoringRef.current && latestVisibleParaRef.current >= 0) {
          persistBookProgress(latestVisibleParaRef.current, false);
        }
      }
    });
    return () => {
      sub.remove();
    };
  }, [persistBookProgress]);

  // Stop TTS, flush latest book reading position & bumpDataVersion on unmount
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      clearRestoreTimers();
      player?.stop();
      const currentArticle = articleRef.current;
      const currentRepo = repoRef.current;
      if (currentArticle?.book_id && currentRepo) {
        const paraIdx = latestVisibleParaRef.current;
        if (
          !isRestoringRef.current &&
          paraIdx >= 0 &&
          paraIdx !== lastSavedParaRef.current
        ) {
          lastSavedParaRef.current = paraIdx;
          void currentRepo
            .updateBookProgress(
              currentArticle.book_id,
              currentArticle.id,
              paraIdx
            )
            .finally(() => {
              bumpRef.current();
            });
        } else {
          bumpRef.current();
        }
      }
    };
  }, [clearRestoreTimers]);

  // Safe TTS auto-scroll for virtualized FlatList
  useEffect(() => {
    if (activeSentenceIdx === null) return;
    const item = flattened[activeSentenceIdx];
    if (!item || !listRef.current) return;
    try {
      listRef.current.scrollToIndex({
        index: item.paragraphListIndex,
        animated: true,
        viewPosition: 0.2,
      });
    } catch {
      // Ignore transient layout failures; onScrollToIndexFailed handles retries
    }
  }, [activeSentenceIdx, flattened]);

  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      if (isRestoringRef.current && restoreTargetRef.current !== null) {
        const targetIdx = restoreTargetRef.current;
        if (restoreDoneTimerRef.current) {
          clearTimeout(restoreDoneTimerRef.current);
          restoreDoneTimerRef.current = null;
        }
        const offset = Math.max(0, info.averageItemLength * targetIdx);
        listRef.current?.scrollToOffset({ offset, animated: false });

        if (restoreAttemptsRef.current >= 12) {
          isRestoringRef.current = false;
          restoreTargetRef.current = null;
          latestVisibleParaRef.current = targetIdx;
          return;
        }

        restoreAttemptsRef.current += 1;
        if (restoreTimerRef.current) {
          clearTimeout(restoreTimerRef.current);
        }
        restoreTimerRef.current = setTimeout(() => {
          if (!isRestoringRef.current || restoreTargetRef.current !== targetIdx) {
            return;
          }
          try {
            listRef.current?.scrollToIndex({
              index: targetIdx,
              animated: false,
              viewPosition: 0,
            });
          } catch {
            // Triggers onScrollToIndexFailed retry
          }
          restoreDoneTimerRef.current = setTimeout(() => {
            if (!isRestoringRef.current || restoreTargetRef.current !== targetIdx) {
              return;
            }
            isRestoringRef.current = false;
            restoreTargetRef.current = null;
            latestVisibleParaRef.current = targetIdx;
            const firstSentIdx = paraFirstSentenceMapRef.current.get(targetIdx);
            if (firstSentIdx !== undefined && !ttsIsPlayingRef.current) {
              playerRef.current?.syncVisibleIndex(firstSentIdx);
            }
          }, 180);
        }, 80);
        return;
      }

      const offset = Math.max(0, info.averageItemLength * info.index);
      listRef.current?.scrollToOffset({ offset, animated: true });
      setTimeout(() => {
        try {
          listRef.current?.scrollToIndex({
            index: info.index,
            animated: true,
            viewPosition: 0.2,
          });
        } catch {
          // Safe ignore
        }
      }, 150);
    },
    []
  );

  const handleScrollBeginDrag = useCallback(() => {
    if (isRestoringRef.current) {
      clearRestoreTimers();
      isRestoringRef.current = false;
      restoreTargetRef.current = null;
    }
  }, [clearRestoreTimers]);

  const handleScrollSettled = useCallback(() => {
    if (!isRestoringRef.current && latestVisibleParaRef.current >= 0) {
      persistBookProgress(latestVisibleParaRef.current, false);
    }
  }, [persistBookProgress]);

  // Silent book reading progress & bottom TTS sentence sync via FlatList viewable items
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 30,
  }).current;

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const currentArticle = articleRef.current;
      const currentRepo = repoRef.current;
      if (!currentArticle || viewableItems.length === 0) return;

      const firstParaToken = viewableItems.find((vt) => {
        const val = vt.item as ReaderListItem | undefined;
        return val && val.kind === 'paragraph';
      });
      if (!firstParaToken) return;

      const paraIdx = (firstParaToken.item as Extract<
        ReaderListItem,
        { kind: 'paragraph' }
      >).listIndex;

      if (isRestoringRef.current) return;

      latestVisibleParaRef.current = paraIdx;

      // Auto-sync bottom TTS bar to first sentence of visible paragraph when idle
      if (!ttsIsPlayingRef.current) {
        const firstSentIdx = paraFirstSentenceMapRef.current.get(paraIdx);
        if (firstSentIdx !== undefined) {
          playerRef.current?.syncVisibleIndex(firstSentIdx);
        }
      }

      // Silently persist novel reading progress to SQLite (NO bumpDataVersion during scroll)
      if (!currentArticle.book_id || !currentRepo) return;
      if (paraIdx === lastSavedParaRef.current) return;

      const now = Date.now();
      if (now - lastSaveTimeRef.current < 1000) return;

      lastSavedParaRef.current = paraIdx;
      lastSaveTimeRef.current = now;
      void currentRepo
        .updateBookProgress(currentArticle.book_id, currentArticle.id, paraIdx)
        .catch(() => {
          // Non-fatal progress save failure
        });
    }
  ).current;

  const handleTapToken = useCallback(
    async (token: Token, sentence: Sentence, tokenKey: string) => {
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

  const handleLongPressToken = useCallback(
    async (sentence: Sentence, globalIdx: number) => {
      if (!article || !repo) return;
      const sentenceKey = makeSentenceAnalysisKey(
        article.language,
        sentence.text
      );

      setAiError(null);
      setAiLoading(false);
      setAnalysisTarget({
        sentenceNumber: globalIdx + 1,
        sentenceText: sentence.text,
        sentenceKey,
        language: article.language,
        script: article.script,
        existingTranslationVi: sentence.translation_vi,
      });

      // 1. Check permanent SQLite cache first
      const cached = await repo.getSentenceAnalysis(sentenceKey);
      if (cached) {
        setAnalysisData(cached);
        return;
      }

      // 2. Fallback to pre-baked sentence.analysis from pack if available
      if (sentence.analysis) {
        setAnalysisData(sentence.analysis);
        return;
      }

      // 3. Instant 0-network offline heuristic fallback
      const offline = buildOfflineSentenceAnalysis(
        sentence,
        article.language,
        article.script
      );
      setAnalysisData(offline);
    },
    [article, repo]
  );

  const handleRunAiAnalysis = useCallback(async () => {
    if (!analysisTarget || !repo) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await analyzeSentenceWithGemini({
        sentenceText: analysisTarget.sentenceText,
        language: analysisTarget.language,
        script: analysisTarget.script,
        existingTranslationVi: analysisTarget.existingTranslationVi,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      await repo.saveSentenceAnalysis(
        analysisTarget.sentenceKey,
        analysisTarget.sentenceText,
        analysisTarget.language,
        analysisTarget.script,
        result
      );
      setAnalysisData(result);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Không thể phân tích câu bằng Gemini AI.'
      );
    } finally {
      setAiLoading(false);
    }
  }, [analysisTarget, repo, settings.geminiApiKey, settings.geminiModel]);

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

  const handleToggleRead = useCallback(async () => {
    if (!repo || !article) return;
    const nextRead = !article.is_read;
    const readAt = nextRead ? Date.now() : null;
    setArticle((prev) =>
      prev ? { ...prev, is_read: nextRead, read_at: readAt } : prev
    );
    await repo.setArticleRead(article.id, nextRead);
    bumpDataVersion();
  }, [repo, article, bumpDataVersion]);

  const isBookChapter = Boolean(article?.book_id);
  const headerScreenTitle = isBookChapter
    ? bookInfo?.title || article?.source_name || 'Đọc sách'
    : article?.source_name || 'Đọc báo';

  const footerContent = useMemo(() => {
    if (!article) return null;
    return (
      <View style={styles.footerWrap}>
        {/* News mark-as-read button (hidden for novels) */}
        {!isBookChapter ? (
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
        ) : null}

        {/* Book chapter end label + navigation bar */}
        {isBookChapter && article.book_id ? (
          <>
            <Text style={[styles.endChapterLabel, { color: theme.textMuted }]}>
              {bookChapters.length > 0
                ? `— Hết Chương ${article.chapter_index ?? currentChapterPos + 1} / ${bookChapters.length} —`
                : `— Hết Chương ${article.chapter_index ?? 1} —`}
            </Text>
            <View
              style={[
                styles.chapterNavBar,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <TouchableOpacity
                activeOpacity={0.75}
                disabled={!prevChapter}
                onPress={() => {
                  if (prevChapter) {
                    router.replace(`/article/${prevChapter.id}`);
                  }
                }}
                style={[
                  styles.chapterNavBtn,
                  { opacity: prevChapter ? 1 : 0.35 },
                ]}
              >
                <Ionicons name="arrow-back" size={16} color={theme.text} />
                <Text
                  numberOfLines={1}
                  style={[styles.chapterNavText, { color: theme.text }]}
                >
                  Chương trước
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  router.push(
                    `/book/${article.book_id}` as Parameters<
                      typeof router.push
                    >[0]
                  );
                }}
                style={[
                  styles.chapterTocBtn,
                  {
                    backgroundColor: theme.primaryMuted,
                    borderColor: theme.primary + '44',
                  },
                ]}
              >
                <Ionicons name="list-outline" size={16} color={theme.primary} />
                <Text style={[styles.chapterNavText, { color: theme.primary }]}>
                  Mục lục
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.75}
                disabled={!nextChapter}
                onPress={() => {
                  if (nextChapter) {
                    router.replace(`/article/${nextChapter.id}`);
                  }
                }}
                style={[
                  styles.chapterNavBtn,
                  styles.chapterNavBtnRight,
                  { opacity: nextChapter ? 1 : 0.35 },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.chapterNavText, { color: theme.text }]}
                >
                  Chương tiếp
                </Text>
                <Ionicons name="arrow-forward" size={16} color={theme.text} />
              </TouchableOpacity>
            </View>
          </>
        ) : null}
      </View>
    );
  }, [
    article,
    theme,
    isBookChapter,
    bookChapters.length,
    currentChapterPos,
    prevChapter,
    nextChapter,
    handleToggleRead,
    router,
  ]);

  const renderReaderItem = useCallback(
    ({ item }: ListRenderItemInfo<ReaderListItem>) => {
      if (item.kind === 'footer') {
        return footerContent;
      }
      if (!article) return null;
      const para = item.paragraph;
      return (
        <View
          style={[
            styles.paragraphCard,
            {
              backgroundColor: theme.readerSurface,
              borderColor: theme.borderSubtle,
            },
          ]}
        >
          <View style={styles.sentencesCol}>
            {para.sentences.map((sent) => {
              const gIdx =
                sentenceIndexMap.get(`${para.index}:${sent.index}`) ?? 0;
              const isActiveTts = activeSentenceIdx === gIdx;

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
                          hiddenLevels={hiddenLevelsSet}
                          selected={selectedTokenKey === tokenKey}
                          fontSize={currentFontSize}
                          onPress={(t) =>
                            void handleTapToken(t, sent, tokenKey)
                          }
                          onLongPress={() =>
                            void handleLongPressToken(sent, gIdx)
                          }
                        />
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      );
    },
    [
      article,
      footerContent,
      theme,
      sentenceIndexMap,
      activeSentenceIdx,
      showRuby,
      highlightMode,
      hiddenLevelsSet,
      selectedTokenKey,
      currentFontSize,
      handleTapToken,
      handleLongPressToken,
    ]
  );

  const listHeader = useMemo(() => {
    if (!article) return null;
    const scriptColors = theme.scripts[article.script] ?? theme.scripts.ja;
    return (
      <View style={styles.articleHeader}>
        <View style={styles.metaBadges}>
          {isBookChapter && article.chapter_index ? (
            <Badge
              label={`Chương ${article.chapter_index}`}
              bg={theme.primaryMuted}
              fg={theme.primary}
              border={theme.primary + '44'}
            />
          ) : (
            <Badge
              label={article.source_name}
              bg={theme.surfaceAlt}
              fg={theme.text}
            />
          )}
          <Badge
            label={getScriptLabel(article.script)}
            bg={scriptColors.bg}
            fg={scriptColors.fg}
            border={scriptColors.border}
          />
          {!isBookChapter ? (
            <Text style={[styles.dateText, { color: theme.textMuted }]}>
              {formatPublishedDate(article.published_at)}
            </Text>
          ) : bookInfo?.author ? (
            <Text style={[styles.dateText, { color: theme.textMuted }]}>
              {bookInfo.author}
            </Text>
          ) : null}
        </View>

        <Text style={[styles.titleOriginal, { color: theme.text }]}>
          {article.title}
        </Text>
        {!isBookChapter && article.title_vi ? (
          <View style={styles.titleTransWrap}>
            <TouchableOpacity
              onPress={() => setTitleTransOpen((prev) => !prev)}
              style={styles.miniAction}
              hitSlop={6}
            >
              <Ionicons
                name={titleTransOpen ? 'chevron-up' : 'language-outline'}
                size={14}
                color={theme.textMuted}
              />
              <Text style={[styles.miniActionText, { color: theme.textMuted }]}>
                {titleTransOpen ? 'Ẩn dịch tiêu đề' : 'Dịch tiêu đề'}
              </Text>
            </TouchableOpacity>
            {titleTransOpen ? (
              <Text
                style={[
                  styles.sentTranslation,
                  {
                    color: theme.textSecondary,
                    backgroundColor: theme.surfaceAlt,
                  },
                ]}
              >
                {article.title_vi}
              </Text>
            ) : null}
          </View>
        ) : null}

        <LevelDistributionBar
          article={article}
          theme={theme}
          hiddenLevels={settings.hiddenHighlightLevels}
          onToggleLevel={(lvl) => void toggleHighlightLevel(lvl)}
        />

        <Text style={[styles.tipText, { color: theme.textMuted }]}>
          Chạm từ để tra nghĩa · Ấn giữ từ bất kỳ để phân tích câu.
        </Text>
      </View>
    );
  }, [
    article,
    theme,
    isBookChapter,
    bookInfo,
    titleTransOpen,
    settings.hiddenHighlightLevels,
    toggleHighlightLevel,
  ]);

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
          title="Không thể mở nội dung"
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
          title="Không tìm thấy nội dung"
          subtitle="Bài báo hoặc chương sách này có thể đã bị xóa khỏi bộ nhớ offline."
        />
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: theme.readerBackground }]}
    >
      <JsStack.Screen
        options={{
          title: headerScreenTitle,
          headerRight: !isBookChapter
            ? () => (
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
              )
            : undefined,
        }}
      />

      {/* Virtualized Paragraph Reader */}
      <FlatList
        ref={listRef}
        data={readerItems}
        keyExtractor={(item) =>
          item.kind === 'footer' ? '__footer__' : `p-${item.paragraph.index}`
        }
        renderItem={renderReaderItem}
        ListHeaderComponent={listHeader}
        contentContainerStyle={styles.scrollContent}
        ItemSeparatorComponent={ParaSeparator}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={16}
        maxToRenderPerBatch={20}
        windowSize={17}
        updateCellsBatchingPeriod={20}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScrollBeginDrag={handleScrollBeginDrag}
        onMomentumScrollEnd={handleScrollSettled}
        onScrollEndDrag={handleScrollSettled}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
      />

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
        canPrevWord={selectedTokenIndex > 0}
        canNextWord={
          selectedTokenIndex >= 0 &&
          selectedTokenIndex < interactiveTokens.length - 1
        }
        onPrevWord={() => {
          if (selectedTokenIndex > 0) {
            const prev = interactiveTokens[selectedTokenIndex - 1];
            void handleTapToken(prev.token, prev.sentence, prev.tokenKey);
          }
        }}
        onNextWord={() => {
          if (
            selectedTokenIndex >= 0 &&
            selectedTokenIndex < interactiveTokens.length - 1
          ) {
            const next = interactiveTokens[selectedTokenIndex + 1];
            void handleTapToken(next.token, next.sentence, next.tokenKey);
          }
        }}
      />

      {/* Hybrid Sentence Analysis Modal */}
      <SentenceAnalysisModal
        visible={Boolean(analysisTarget)}
        target={analysisTarget}
        analysis={analysisData}
        theme={theme}
        ttsRate={ttsState.rate}
        hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
        aiLoading={aiLoading}
        aiError={aiError}
        onClose={() => {
          setAnalysisTarget(null);
          setAnalysisData(null);
          setAiError(null);
          setAiLoading(false);
        }}
        onRunAiAnalysis={() => void handleRunAiAnalysis()}
        onOpenSettings={() => router.push('/(tabs)/settings')}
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
  titleTransWrap: {
    gap: 4,
    alignItems: 'flex-start',
  },
  tipText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  paraGap: {
    height: spacing.md,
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
  footerWrap: {
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  endChapterLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  markReadBtn: {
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
  chapterNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chapterNavBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  chapterNavBtnRight: {
    justifyContent: 'flex-end',
  },
  chapterTocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chapterNavText: {
    fontSize: 13,
    fontWeight: '700',
  },
});

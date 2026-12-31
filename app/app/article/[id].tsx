import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  FlatList,
  ListRenderItemInfo,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewToken,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Ionicons } from '@expo/vector-icons';
import {
  analyzeArticleBatchWithAi,
  analyzeSentenceWithKeyRotation,
  Article,
  BatchAiProgress,
  BatchAiSentenceInput,
  BookWithProgress,
  buildOfflineSentenceAnalysis,
  buildTitleSentence,
  Deck,
  HighlightMode,
  makeSentenceAnalysisKey,
  Paragraph,
  resolveGeminiKeyList,
  Sentence,
  SentenceAnalysis,
  SentenceTTSPlayer,
  Token,
  TTSPlayerState,
  VocabEntry,
} from '../../src/core';
import {
  findAdjacentInteractiveToken,
  isTokenHighlighted,
  SelectedTokenPos,
} from '../../src/core/analysis/tokenNavigation';
import {
  beginDrag,
  createScrollHeaderState,
  endDrag,
  freezeLayout,
  ScrollHeaderState,
  stepScrollHeader,
} from '../../src/ui/gestures/scrollHeader';
import { useApp } from '../../src/ui/context/AppContext';
import { Badge } from '../../src/ui/components/Badge';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { LevelDistributionBar } from '../../src/ui/components/LevelDistributionBar';
import { RubyToken } from '../../src/ui/components/RubyToken';
import {
  QuickNavOption,
  TTSPlayerBar,
} from '../../src/ui/components/ReaderControlsBar';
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
  ThemeColors,
} from '../../src/ui/theme';

const DEFAULT_FONT_SIZE = 20;
const HEADER_BAR_HEIGHT = 56;
const TITLE_ANALYSIS_INDEX = -2;

interface FlattenedSentence {
  globalIndex: number;
  paragraphIndex: number;
  paragraphListIndex: number;
  sentence: Sentence;
}

type ReaderListItem =
  | { kind: 'paragraph'; paragraph: Paragraph; listIndex: number }
  | { kind: 'footer'; id: '__footer__' };

const ParaSeparator = () => <View style={styles.paraGap} />;

const DE_CLOSE_PUNCT_RE = /^[.,!?;:)\]}"»›…—–]/;
const DE_OPEN_PUNCT_RE = /^[(\[{"«‹„]$/;

function needsGermanGap(prevTok: Token | undefined, curTok: Token): boolean {
  if (!prevTok) return false;
  const prev = prevTok.s;
  const cur = curTok.s;
  if (!prev.trim() || !cur.trim()) return false;
  if (DE_CLOSE_PUNCT_RE.test(cur)) return false;
  if (DE_OPEN_PUNCT_RE.test(prev)) return false;
  return true;
}

interface ParagraphCardProps {
  paragraph: Paragraph;
  paraListIdx: number;
  theme: ThemeColors;
  showRuby: boolean;
  isSpaceSeparated: boolean;
  highlightMode: HighlightMode;
  hiddenLevels: ReadonlySet<string>;
  fontSize: number;
  selectedTokenKey: string | null;
  activeSentenceIdx: number | null;
  paraFirstSentenceIndex: number;
  onPressToken: (
    token: Token,
    sentence: Sentence,
    tokenKey: string,
    paraListIdx: number,
    sentIdx: number,
    tokIdx: number
  ) => void;
  onLongPressSentence: (sentence: Sentence, globalIdx: number) => void;
}

const ParagraphCard = React.memo(function ParagraphCard({
  paragraph,
  paraListIdx,
  theme,
  showRuby,
  isSpaceSeparated,
  highlightMode,
  hiddenLevels,
  fontSize,
  selectedTokenKey,
  activeSentenceIdx,
  paraFirstSentenceIndex,
  onPressToken,
  onLongPressSentence,
}: ParagraphCardProps) {
  const spaceGapWidth = Math.round(fontSize * 0.22);
  return (
    <View style={styles.paragraphCard}>
      <View style={styles.sentencesCol}>
        {paragraph.sentences.map((sent, sIdx) => {
          const gIdx = paraFirstSentenceIndex + sIdx;
          const isActiveTts = activeSentenceIdx === gIdx;

          return (
            <View
              key={`s-${paragraph.index}-${sent.index}`}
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
                  const tokenKey = `${paragraph.index}:${sent.index}:${tIdx}`;
                  const rubyNode = (
                    <RubyToken
                      token={tok}
                      theme={theme}
                      showRuby={showRuby}
                      isSpaceSeparated={isSpaceSeparated}
                      highlightMode={highlightMode}
                      hiddenLevels={hiddenLevels}
                      selected={selectedTokenKey === tokenKey}
                      fontSize={fontSize}
                      tokenKey={tokenKey}
                      sentence={sent}
                      sentenceGlobalIndex={gIdx}
                      paraListIdx={paraListIdx}
                      sentIdx={sIdx}
                      tokIdx={tIdx}
                      onPressToken={onPressToken}
                      onLongPressSentence={onLongPressSentence}
                    />
                  );
                  if (isSpaceSeparated && needsGermanGap(sent.tokens[tIdx - 1], tok)) {
                    return (
                      <View
                        key={tokenKey}
                        style={{ marginLeft: spaceGapWidth }}
                      >
                        {rubyNode}
                      </View>
                    );
                  }
                  return <React.Fragment key={tokenKey}>{rubyNode}</React.Fragment>;
                })}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
});

interface IsolatedTTSBarProps {
  theme: ThemeColors;
  player: SentenceTTSPlayer;
  initialRate: number;
  fontSize: number;
  quickNavOptions: QuickNavOption[];
  onSelectFontSize: (size: number) => void;
  subscribe: (listener: (state: TTSPlayerState) => void) => () => void;
  onStopComplete: () => void;
}

/** Isolates high-frequency TTS index updates so silent scrolling never re-renders the reader FlatList. */
const IsolatedTTSBar = React.memo(function IsolatedTTSBar({
  theme,
  player,
  initialRate,
  fontSize,
  quickNavOptions,
  onSelectFontSize,
  subscribe,
  onStopComplete,
}: IsolatedTTSBarProps) {
  const [ttsState, setTtsState] = useState<TTSPlayerState>(() => ({
    ...player.getState(),
    rate: player.getState().rate || initialRate,
  }));

  useEffect(() => {
    setTtsState(player.getState());
    return subscribe((next) => {
      setTtsState(next);
    });
  }, [player, subscribe]);

  const handlePlayPause = useCallback(() => {
    if (player.getState().isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  }, [player]);

  const handlePrev = useCallback(() => player.prev(), [player]);
  const handleNext = useCallback(() => player.next(), [player]);
  const handleStop = useCallback(() => {
    player.stop();
    onStopComplete();
  }, [player, onStopComplete]);
  const handleToggleRepeat = useCallback(() => {
    player.toggleRepeatAll();
  }, [player]);
  const handleSelectRate = useCallback(
    (rate: number) => player.setRate(rate),
    [player]
  );

  return (
    <TTSPlayerBar
      theme={theme}
      playerState={ttsState}
      fontSize={fontSize}
      quickNavOptions={quickNavOptions}
      onPlayPause={handlePlayPause}
      onPrev={handlePrev}
      onNext={handleNext}
      onStop={handleStop}
      onToggleRepeat={handleToggleRepeat}
      onSelectRate={handleSelectRate}
      onSelectFontSize={onSelectFontSize}
    />
  );
});

export default function ArticleReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    repo,
    theme,
    settings,
    updateSettings,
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
  const currentFontSize = settings.readerFontSize || DEFAULT_FONT_SIZE;

  // Auto-hide floating overlay header on user drag (no FlatList layout shift)
  const [headerVisible, setHeaderVisible] = useState(true);
  const scrollHeaderStateRef = useRef<ScrollHeaderState>(
    createScrollHeaderState(true, 0)
  );
  const headerTranslateY = useRef(new Animated.Value(0)).current;
  const headerAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const overlayHeaderHeight = HEADER_BAR_HEIGHT + insets.top;

  const animateHeaderVisibility = useCallback(
    (visible: boolean) => {
      headerAnimRef.current?.stop();
      headerAnimRef.current = Animated.timing(headerTranslateY, {
        toValue: visible ? 0 : -(HEADER_BAR_HEIGHT + insets.top + 8),
        duration: 180,
        useNativeDriver: true,
      });
      headerAnimRef.current.start();
    },
    [headerTranslateY, insets.top]
  );

  // In-memory chapter vocab version to hydrate title highlights once vocab cache finishes loading
  const [vocabCacheVersion, setVocabCacheVersion] = useState(0);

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

  // In-memory chapter vocab cache for 0ms synchronous tap & swipe lookup
  const vocabCacheRef = useRef<Map<string, VocabEntry>>(new Map());
  const selectedTokenKeyRef = useRef<string | null>(null);

  // Word popup state (lightweight position instead of 20k token array)
  const [popupCtx, setPopupCtx] = useState<WordPopupContext | null>(null);
  const [selectedPos, setSelectedPos] = useState<SelectedTokenPos | null>(null);
  selectedTokenKeyRef.current = selectedPos?.tokenKey ?? null;

  // Hybrid sentence analysis modal state
  const [analysisTarget, setAnalysisTarget] =
    useState<SentenceAnalysisTarget | null>(null);
  const [analysisData, setAnalysisData] = useState<SentenceAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const analysisIdxRef = useRef<number>(-1);
  const analysisRequestIdRef = useRef<number>(0);

  // Resumable whole-article / chapter AI analysis state
  const [analyzedKeysCount, setAnalyzedKeysCount] = useState(0);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchAiProgress | null>(
    null
  );
  const batchStopRef = useRef(false);
  const batchMountedRef = useRef(true);

  const geminiKeyList = useMemo(
    () => resolveGeminiKeyList(settings),
    [settings]
  );
  const hasGeminiKey = geminiKeyList.length > 0;
  const isSpaceSeparated = article?.language === 'de';

  // Offline TTS player (state isolated inside IsolatedTTSBar so silent scroll causes 0 FlatList re-renders)
  const playerRef = useRef<SentenceTTSPlayer | null>(null);
  if (!playerRef.current) {
    playerRef.current = new SentenceTTSPlayer();
  }
  const ttsListenersRef = useRef<Set<(state: TTSPlayerState) => void>>(new Set());
  const ttsIsPlayingRef = useRef<boolean>(false);
  const ttsRateRef = useRef<number>(settings.defaultTtsRate);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(
    null
  );

  const subscribeTts = useCallback(
    (listener: (state: TTSPlayerState) => void) => {
      ttsListenersRef.current.add(listener);
      return () => {
        ttsListenersRef.current.delete(listener);
      };
    },
    []
  );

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

  // Flatten sentences for TTS playback & O(1) paragraph-to-sentence offset lookup
  const { flattened, paraFirstSentenceIndices, paraFirstSentenceMap } = useMemo(() => {
    const list: FlattenedSentence[] = [];
    const indices: number[] = [];
    const map = new Map<number, number>();
    if (!article) {
      return {
        flattened: list,
        paraFirstSentenceIndices: indices,
        paraFirstSentenceMap: map,
      };
    }
    let g = 0;
    article.paragraphs.forEach((p, listIdx) => {
      indices.push(g);
      if (p.sentences.length > 0) {
        map.set(listIdx, g);
      }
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
    return {
      flattened: list,
      paraFirstSentenceIndices: indices,
      paraFirstSentenceMap: map,
    };
  }, [article]);

  const paraFirstSentenceMapRef = useRef<Map<number, number>>(new Map());
  paraFirstSentenceMapRef.current = paraFirstSentenceMap;
  const flattenedRef = useRef<FlattenedSentence[]>([]);
  flattenedRef.current = flattened;

  const activeTtsParaListIdx = useMemo(() => {
    if (activeSentenceIdx === null) return -1;
    return flattened[activeSentenceIdx]?.paragraphListIndex ?? -1;
  }, [activeSentenceIdx, flattened]);

  const titleSentence = useMemo<Sentence | null>(
    () =>
      article
        ? buildTitleSentence(article, vocabCacheRef.current)
        : null,
    [article, vocabCacheVersion]
  );
  const titleSentenceRef = useRef<Sentence | null>(null);
  titleSentenceRef.current = titleSentence;

  // Deduplicated sentence list for whole-article / chapter resumable AI analysis
  const batchSentenceInputs = useMemo<BatchAiSentenceInput[]>(() => {
    if (!article) return [];
    const seen = new Set<string>();
    const list: BatchAiSentenceInput[] = [];
    const push = (
      sentenceKey: string,
      sentenceText: string,
      existingTranslationVi?: string
    ) => {
      const text = sentenceText.trim();
      if (!text || seen.has(sentenceKey)) return;
      seen.add(sentenceKey);
      list.push({ sentenceKey, sentenceText: text, existingTranslationVi });
    };
    if (titleSentence && titleSentence.text.trim()) {
      push(
        `${article.id}:title`,
        titleSentence.text,
        article.title_vi || undefined
      );
    }
    for (const item of flattened) {
      push(
        makeSentenceAnalysisKey(article.language, item.sentence.text),
        item.sentence.text,
        item.sentence.translation_vi || undefined
      );
    }
    return list;
  }, [article, titleSentence, flattened]);

  const refreshAnalyzedCount = useCallback(async () => {
    const currentRepo = repoRef.current;
    if (!currentRepo || batchSentenceInputs.length === 0) {
      setAnalyzedKeysCount(0);
      return;
    }
    try {
      const doneSet = await currentRepo.getAnalyzedSentenceKeys(
        batchSentenceInputs.map((s) => s.sentenceKey)
      );
      if (batchMountedRef.current) {
        setAnalyzedKeysCount(doneSet.size);
      }
    } catch {
      // Non-fatal
    }
  }, [batchSentenceInputs]);

  useEffect(() => {
    batchMountedRef.current = true;
    return () => {
      batchMountedRef.current = false;
      batchStopRef.current = true;
    };
  }, []);

  useEffect(() => {
    void refreshAnalyzedCount();
  }, [refreshAnalyzedCount]);

  const wordSwipeFilter = useCallback(
    (tok: Token) => isTokenHighlighted(tok, highlightMode, hiddenLevelsSet),
    [highlightMode, hiddenLevelsSet]
  );
  const wordSwipeFilterRef = useRef(wordSwipeFilter);
  wordSwipeFilterRef.current = wordSwipeFilter;

  const canPrevWord = useMemo(() => {
    if (!article || !selectedPos) return false;
    return Boolean(
      findAdjacentInteractiveToken(
        article.paragraphs,
        selectedPos,
        -1,
        titleSentence,
        wordSwipeFilter
      )
    );
  }, [article, selectedPos, titleSentence, wordSwipeFilter]);

  const canNextWord = useMemo(() => {
    if (!article || !selectedPos) return false;
    return Boolean(
      findAdjacentInteractiveToken(
        article.paragraphs,
        selectedPos,
        1,
        titleSentence,
        wordSwipeFilter
      )
    );
  }, [article, selectedPos, titleSentence, wordSwipeFilter]);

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
    vocabCacheRef.current.clear();
    setVocabCacheVersion(0);
    scrollHeaderStateRef.current = freezeLayout(
      createScrollHeaderState(true, 0),
      Date.now(),
      650
    );
    setHeaderVisible(true);
    headerAnimRef.current?.stop();
    headerTranslateY.setValue(0);
    setPopupCtx(null);
    setSelectedPos(null);
    setAnalysisTarget(null);
    setAnalysisData(null);
    setAiError(null);
    setAiLoading(false);
    analysisIdxRef.current = -1;
    analysisRequestIdRef.current += 1;
    batchStopRef.current = true;
    setBatchRunning(false);
    setBatchProgress(null);
    setAnalyzedKeysCount(0);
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
          // Use lightweight summaries so opening a chapter of a 48-chapter novel avoids parsing 50 MB JSON
          const [book, chapters] = await Promise.all([
            repo.getBookById(art.book_id),
            repo.getBookChapterSummaries(art.book_id),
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
            scrollHeaderStateRef.current = freezeLayout(
              scrollHeaderStateRef.current,
              Date.now(),
              650
            );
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

        // Non-blocking background preload of all chapter vocab into RAM for 0ms synchronous lookup
        if (art) {
          const vids: string[] = [];
          for (const para of art.paragraphs) {
            for (const sent of para.sentences) {
              for (const tok of sent.tokens) {
                if (!tok.p && tok.vid) {
                  vids.push(tok.vid);
                }
              }
            }
          }
          if (vids.length > 0) {
            void repo
              .getVocabByIds(vids)
              .then((map) => {
                if (!active) return;
                const cache = vocabCacheRef.current;
                for (const [k, v] of Object.entries(map)) {
                  cache.set(k, v);
                }
                setVocabCacheVersion((v) => v + 1);
              })
              .catch(() => {
                // Non-fatal; individual tap falls back to getVocabById
              });
          }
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
        title: article.title,
        startIndex: initialSentIdx,
        rate: settings.defaultTtsRate,
        onSentenceChange: (idx) => {
          setActiveSentenceIdx(idx);
        },
        onStateChange: (state) => {
          ttsIsPlayingRef.current = state.isPlaying;
          ttsRateRef.current = state.rate;
          for (const listener of ttsListenersRef.current) {
            listener(state);
          }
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
    scrollHeaderStateRef.current = freezeLayout(
      scrollHeaderStateRef.current,
      Date.now(),
      650
    );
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
        scrollHeaderStateRef.current = freezeLayout(
          scrollHeaderStateRef.current,
          Date.now(),
          450
        );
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

  // Auto-stop TTS and gracefully pause batch AI whenever the user leaves this article/chapter screen
  // (screen lock keeps the route focused so background playback continues uninterrupted)
  useFocusEffect(
    useCallback(() => {
      return () => {
        playerRef.current?.stop();
        setActiveSentenceIdx(null);
        batchStopRef.current = true;
      };
    }, [])
  );

  // Stop TTS, flush latest book reading position & bumpDataVersion on unmount
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      clearRestoreTimers();
      headerAnimRef.current?.stop();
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
        scrollHeaderStateRef.current = freezeLayout(
          scrollHeaderStateRef.current,
          Date.now(),
          650
        );
        const offset = Math.max(0, info.averageItemLength * targetIdx);
        listRef.current?.scrollToOffset({ offset, animated: false });

        if (restoreAttemptsRef.current >= 12) {
          isRestoringRef.current = false;
          restoreTargetRef.current = null;
          latestVisibleParaRef.current = targetIdx;
          scrollHeaderStateRef.current = freezeLayout(
            scrollHeaderStateRef.current,
            Date.now(),
            450
          );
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
          scrollHeaderStateRef.current = freezeLayout(
            scrollHeaderStateRef.current,
            Date.now(),
            650
          );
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
            scrollHeaderStateRef.current = freezeLayout(
              scrollHeaderStateRef.current,
              Date.now(),
              450
            );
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
    scrollHeaderStateRef.current = beginDrag(
      scrollHeaderStateRef.current,
      Date.now()
    );
  }, [clearRestoreTimers]);

  const handleScrollSettled = useCallback(() => {
    scrollHeaderStateRef.current = endDrag(scrollHeaderStateRef.current);
    if (!isRestoringRef.current && latestVisibleParaRef.current >= 0) {
      persistBookProgress(latestVisibleParaRef.current, false);
    }
  }, [persistBookProgress]);

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const prev = scrollHeaderStateRef.current;
      const next = stepScrollHeader(prev, {
        y: e.nativeEvent.contentOffset.y,
        now: Date.now(),
      });
      scrollHeaderStateRef.current = next;
      if (next.visible !== prev.visible) {
        setHeaderVisible(next.visible);
        animateHeaderVisibility(next.visible);
      }
    },
    [animateHeaderVisibility]
  );

  const handleSelectFontSize = useCallback(
    (size: number) => {
      scrollHeaderStateRef.current = freezeLayout(
        scrollHeaderStateRef.current,
        Date.now(),
        650
      );
      void updateSettings({ readerFontSize: size });
    },
    [updateSettings]
  );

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

      if (
        isRestoringRef.current ||
        Date.now() < scrollHeaderStateRef.current.freezeUntil
      ) {
        return;
      }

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

  // 0ms synchronous word lookup from in-memory chapter vocab cache (falls back to SQLite if cache still warming)
  const handleTapToken = useCallback(
    (
      token: Token,
      sentence: Sentence,
      tokenKey: string,
      paraListIdx: number,
      sentIdx: number,
      tokIdx: number
    ) => {
      const currentArticle = articleRef.current;
      if (!currentArticle || token.p) return;

      const nextPos: SelectedTokenPos = { paraListIdx, sentIdx, tokIdx, tokenKey };
      setSelectedPos(nextPos);
      selectedTokenKeyRef.current = tokenKey;

      const rawVid = token.vid;
      const cache = vocabCacheRef.current;
      let vid = rawVid;
      let cachedVocab = vid ? (cache.get(vid) ?? null) : null;

      if (!cachedVocab && currentArticle.language === 'de') {
        const candidates = [
          token.l ? `de:${token.l}` : null,
          token.s ? `de:${token.s}` : null,
          token.l ? `de:${token.l.toLowerCase()}` : null,
          token.s ? `de:${token.s.toLowerCase()}` : null,
        ].filter((c): c is string => Boolean(c));
        for (const cand of candidates) {
          const hit = cache.get(cand);
          if (hit) {
            vid = cand;
            cachedVocab = hit;
            break;
          }
        }
        if (!vid && candidates.length > 0) {
          vid = candidates[0];
        }
      }

      setPopupCtx({
        token,
        vocabId: vid,
        vocab: cachedVocab,
        language: currentArticle.language,
        script: currentArticle.script,
        sentenceText: sentence.text,
        sentenceTranslationVi: sentence.translation_vi,
        articleId: currentArticle.id,
        articleTitle: `${currentArticle.source_name} — ${currentArticle.title}`,
      });

      if (vid && !cachedVocab && repoRef.current) {
        const lookupVid = vid;
        void repoRef.current
          .getVocabById(lookupVid)
          .then((fetched) => {
            if (!fetched) return;
            vocabCacheRef.current.set(lookupVid, fetched);
            if (selectedTokenKeyRef.current !== tokenKey) return;
            setPopupCtx((prev) =>
              prev && prev.vocabId === lookupVid
                ? { ...prev, vocab: fetched }
                : prev
            );
          })
          .catch(() => {
            // Non-fatal fallback miss
          });
      }
    },
    []
  );

  const handleLongPressSentence = useCallback(
    async (sentence: Sentence, globalIdx: number) => {
      const currentArticle = articleRef.current;
      const currentRepo = repoRef.current;
      if (!currentArticle || !currentRepo) return;
      const isTitle = globalIdx === TITLE_ANALYSIS_INDEX;
      const sentenceKey = isTitle
        ? `${currentArticle.id}:title`
        : makeSentenceAnalysisKey(currentArticle.language, sentence.text);

      analysisIdxRef.current = globalIdx;
      const reqId = ++analysisRequestIdRef.current;

      setAiError(null);
      setAiLoading(false);
      setAnalysisTarget({
        sentenceNumber: isTitle ? 0 : globalIdx + 1,
        sentenceText: sentence.text,
        sentenceKey,
        language: currentArticle.language,
        script: currentArticle.script,
        existingTranslationVi: isTitle
          ? currentArticle.title_vi || undefined
          : sentence.translation_vi,
      });

      // Immediately show pre-baked or offline analysis so swiping feels 0ms instant
      const immediate =
        sentence.analysis ??
        buildOfflineSentenceAnalysis(
          sentence,
          currentArticle.language,
          currentArticle.script
        );
      setAnalysisData(immediate);

      // Then upgrade from permanent SQLite cache (e.g. saved Gemini AI result) if still current
      const cached = await currentRepo.getSentenceAnalysis(sentenceKey);
      if (cached && reqId === analysisRequestIdRef.current) {
        setAnalysisData(cached);
      }
    },
    []
  );

  const handleRunAiAnalysis = useCallback(async () => {
    if (!analysisTarget || !repo) return;
    if (geminiKeyList.length === 0) {
      setAiError('Chưa có Gemini API key. Hãy thêm key trong tab Cài đặt.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await analyzeSentenceWithKeyRotation({
        sentenceText: analysisTarget.sentenceText,
        language: analysisTarget.language,
        script: analysisTarget.script,
        existingTranslationVi: analysisTarget.existingTranslationVi,
        keys: geminiKeyList,
        model: settings.geminiModel,
      });
      if (!result.analysis) {
        setAiError(
          result.quotaExhausted
            ? result.error ||
                'Tất cả Gemini API key đều đã hết quota. Vui lòng thêm key mới trong Cài đặt hoặc thử lại sau.'
            : result.error || 'Không thể phân tích câu bằng Gemini AI.'
        );
        return;
      }

      await repo.saveSentenceAnalysis(
        analysisTarget.sentenceKey,
        analysisTarget.sentenceText,
        analysisTarget.language,
        analysisTarget.script,
        result.analysis
      );

      if (
        result.analysis.vocab_items &&
        result.analysis.vocab_items.length > 0
      ) {
        const savedEntries = await repo.upsertAiVocabItems(
          analysisTarget.language,
          result.analysis.vocab_items
        );
        const cache = vocabCacheRef.current;
        for (const [k, v] of Object.entries(savedEntries)) {
          cache.set(k, v);
        }
        setVocabCacheVersion((v) => v + 1);
      }

      setAnalysisData(result.analysis);
      void refreshAnalyzedCount();
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Không thể phân tích câu bằng Gemini AI.'
      );
    } finally {
      setAiLoading(false);
    }
  }, [
    analysisTarget,
    repo,
    geminiKeyList,
    settings.geminiModel,
    refreshAnalyzedCount,
  ]);

  const handleStartBatchAi = useCallback(async () => {
    const currentArticle = articleRef.current;
    const currentRepo = repoRef.current;
    if (!currentArticle || !currentRepo || batchRunning) return;
    if (batchSentenceInputs.length === 0) return;

    if (geminiKeyList.length === 0) {
      router.push('/(tabs)/settings');
      return;
    }

    batchStopRef.current = false;
    setBatchRunning(true);
    setBatchProgress({
      completed: analyzedKeysCount,
      total: batchSentenceInputs.length,
      skippedAlreadyAi: 0,
      newlyAnalyzed: 0,
      savedVocabCount: 0,
      activeKeyIndex: 0,
      activeKeyLabel: geminiKeyList[0]?.label ?? 'Key 1',
      rotatedCount: 0,
      status: 'running',
    });

    try {
      const finalProgress = await analyzeArticleBatchWithAi({
        sentences: batchSentenceInputs,
        language: currentArticle.language,
        script: currentArticle.script,
        settings,
        repo: currentRepo,
        shouldStop: () => batchStopRef.current,
        onProgress: (prog) => {
          if (prog.lastVocabEntries) {
            const cache = vocabCacheRef.current;
            for (const [k, v] of Object.entries(prog.lastVocabEntries)) {
              cache.set(k, v);
            }
            if (batchMountedRef.current) {
              setVocabCacheVersion((v) => v + 1);
            }
          }
          if (batchMountedRef.current) {
            setBatchProgress(prog);
            setAnalyzedKeysCount(prog.completed);
          }
        },
      });
      if (batchMountedRef.current) {
        setBatchProgress(finalProgress);
        setAnalyzedKeysCount(finalProgress.completed);
      }
      void refreshAnalyzedCount();
    } catch (err) {
      if (batchMountedRef.current) {
        setBatchProgress((prev) => ({
          completed: prev?.completed ?? analyzedKeysCount,
          total: batchSentenceInputs.length,
          skippedAlreadyAi: prev?.skippedAlreadyAi ?? 0,
          newlyAnalyzed: prev?.newlyAnalyzed ?? 0,
          savedVocabCount: prev?.savedVocabCount ?? 0,
          activeKeyIndex: prev?.activeKeyIndex ?? 0,
          activeKeyLabel: prev?.activeKeyLabel ?? '',
          rotatedCount: prev?.rotatedCount ?? 0,
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Lỗi không xác định khi phân tích AI.',
        }));
      }
    } finally {
      if (batchMountedRef.current) {
        setBatchRunning(false);
      }
    }
  }, [
    batchRunning,
    batchSentenceInputs,
    geminiKeyList,
    settings,
    analyzedKeysCount,
    router,
    refreshAnalyzedCount,
  ]);

  const handlePauseBatchAi = useCallback(() => {
    batchStopRef.current = true;
  }, []);

  const handleAddToDeck = useCallback(
    async (deckId: string, ctx: WordPopupContext): Promise<boolean> => {
      const currentRepo = repoRef.current;
      if (!currentRepo) return false;

      if (ctx.vocab && ctx.vocabId) {
        await currentRepo.createCardFromVocab(deckId, ctx.vocabId, ctx.vocab, {
          script: ctx.script,
          frontWord: ctx.token?.s || ctx.vocab.lemma,
          exampleSentence: ctx.sentenceText,
          exampleTranslationVi: ctx.sentenceTranslationVi,
          sourceArticleId: ctx.articleId,
          sourceArticleTitle: ctx.articleTitle,
        });
      } else if (ctx.token) {
        await currentRepo.createCard({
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

      bumpRef.current();
      return true;
    },
    [setWordStatus]
  );

  const handleHasCardInDeck = useCallback(
    (deckId: string, vocabId: string) => {
      const currentRepo = repoRef.current;
      if (!currentRepo) return Promise.resolve(false);
      return currentRepo.hasCardForWord(deckId, vocabId);
    },
    []
  );

  const handleCloseWordPopup = useCallback(() => {
    setPopupCtx(null);
    setSelectedPos(null);
  }, []);

  const selectedPosRef = useRef<SelectedTokenPos | null>(null);
  selectedPosRef.current = selectedPos;

  const handlePrevWord = useCallback(() => {
    const currentArticle = articleRef.current;
    const pos = selectedPosRef.current;
    if (!currentArticle || !pos) return;
    const adj = findAdjacentInteractiveToken(
      currentArticle.paragraphs,
      pos,
      -1,
      titleSentenceRef.current,
      wordSwipeFilterRef.current
    );
    if (adj) {
      handleTapToken(
        adj.token,
        adj.sentence,
        adj.pos.tokenKey,
        adj.pos.paraListIdx,
        adj.pos.sentIdx,
        adj.pos.tokIdx
      );
    }
  }, [handleTapToken]);

  const handleNextWord = useCallback(() => {
    const currentArticle = articleRef.current;
    const pos = selectedPosRef.current;
    if (!currentArticle || !pos) return;
    const adj = findAdjacentInteractiveToken(
      currentArticle.paragraphs,
      pos,
      1,
      titleSentenceRef.current,
      wordSwipeFilterRef.current
    );
    if (adj) {
      handleTapToken(
        adj.token,
        adj.sentence,
        adj.pos.tokenKey,
        adj.pos.paraListIdx,
        adj.pos.sentIdx,
        adj.pos.tokIdx
      );
    }
  }, [handleTapToken]);

  const handleCloseAnalysisModal = useCallback(() => {
    analysisIdxRef.current = -1;
    analysisRequestIdRef.current += 1;
    setAnalysisTarget(null);
    setAnalysisData(null);
    setAiError(null);
    setAiLoading(false);
  }, []);

  const hasInteractiveTitle = Boolean(
    titleSentence && titleSentence.tokens.length > 0
  );
  const handlePrevSentence = useCallback(() => {
    const idx = analysisIdxRef.current;
    if (idx > 0 && flattenedRef.current[idx - 1]) {
      void handleLongPressSentence(flattenedRef.current[idx - 1].sentence, idx - 1);
    } else if (
      idx === 0 &&
      titleSentenceRef.current &&
      titleSentenceRef.current.tokens.length > 0
    ) {
      void handleLongPressSentence(titleSentenceRef.current, TITLE_ANALYSIS_INDEX);
    }
  }, [handleLongPressSentence]);

  const handleNextSentence = useCallback(() => {
    const idx = analysisIdxRef.current;
    if (idx === TITLE_ANALYSIS_INDEX && flattenedRef.current[0]) {
      void handleLongPressSentence(flattenedRef.current[0].sentence, 0);
    } else if (idx >= 0 && idx < flattenedRef.current.length - 1) {
      void handleLongPressSentence(flattenedRef.current[idx + 1].sentence, idx + 1);
    }
  }, [handleLongPressSentence]);

  const handleOpenSettings = useCallback(() => {
    router.push('/(tabs)/settings');
  }, [router]);

  const handleStopComplete = useCallback(() => {
    setActiveSentenceIdx(null);
  }, []);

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
  const currentBookId = article?.book_id ?? null;

  const quickNavOptions = useMemo<QuickNavOption[]>(() => {
    const items: QuickNavOption[] = [
      {
        id: 'back',
        label: 'Quay lại trang trước',
        icon: 'arrow-back-outline',
        onPress: () => router.back(),
      },
    ];
    if (currentBookId) {
      items.push({
        id: 'toc',
        label: 'Mục lục sách',
        icon: 'list-outline',
        onPress: () =>
          router.push(`/book/${currentBookId}` as Parameters<typeof router.push>[0]),
      });
    }
    items.push(
      {
        id: 'news',
        label: 'Đọc báo (Trang chủ)',
        icon: 'newspaper-outline',
        onPress: () => router.navigate('/(tabs)'),
      },
      {
        id: 'books',
        label: 'Đọc sách',
        icon: 'library-outline',
        onPress: () =>
          router.navigate('/(tabs)/books' as Parameters<typeof router.navigate>[0]),
      },
      {
        id: 'decks',
        label: 'Flashcards',
        icon: 'layers-outline',
        onPress: () => router.navigate('/(tabs)/decks'),
      },
      {
        id: 'vocab',
        label: 'Từ vựng',
        icon: 'book-outline',
        onPress: () => router.navigate('/(tabs)/vocab'),
      },
      {
        id: 'settings',
        label: 'Cài đặt',
        icon: 'settings-outline',
        onPress: () => router.navigate('/(tabs)/settings'),
      }
    );
    return items;
  }, [currentBookId, router]);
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

  const selectedParaListIdx = selectedPos?.paraListIdx ?? -1;
  const selectedTokenKey = selectedPos?.tokenKey ?? null;

  const renderReaderItem = useCallback(
    ({ item }: ListRenderItemInfo<ReaderListItem>) => {
      if (item.kind === 'footer') {
        return footerContent;
      }
      return (
        <ParagraphCard
          paragraph={item.paragraph}
          paraListIdx={item.listIndex}
          theme={theme}
          showRuby={showRuby}
          isSpaceSeparated={isSpaceSeparated}
          highlightMode={highlightMode}
          hiddenLevels={hiddenLevelsSet}
          fontSize={currentFontSize}
          selectedTokenKey={
            selectedParaListIdx === item.listIndex ? selectedTokenKey : null
          }
          activeSentenceIdx={
            activeTtsParaListIdx === item.listIndex ? activeSentenceIdx : null
          }
          paraFirstSentenceIndex={paraFirstSentenceIndices[item.listIndex] ?? 0}
          onPressToken={handleTapToken}
          onLongPressSentence={handleLongPressSentence}
        />
      );
    },
    [
      footerContent,
      theme,
      showRuby,
      isSpaceSeparated,
      highlightMode,
      hiddenLevelsSet,
      currentFontSize,
      selectedParaListIdx,
      selectedTokenKey,
      activeTtsParaListIdx,
      activeSentenceIdx,
      paraFirstSentenceIndices,
      handleTapToken,
      handleLongPressSentence,
    ]
  );

  const keyExtractor = useCallback(
    (item: ReaderListItem) =>
      item.kind === 'footer' ? '__footer__' : `p-${item.paragraph.index}`,
    []
  );

  const selectedTitleTokenKey =
    selectedParaListIdx === -1 ? selectedTokenKey : null;

  const listHeader = useMemo(() => {
    if (!article) return null;
    const scriptColors = theme.scripts[article.script] ?? theme.scripts.ja;
    const titleFontSize = Math.max(currentFontSize + 3, 21);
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

        {titleSentence && titleSentence.tokens.length > 0 ? (
          <View style={styles.titleTokensFlow}>
            {titleSentence.tokens.map((tok, tIdx) => {
              const tokenKey = `title:${tIdx}`;
              const rubyNode = (
                <RubyToken
                  token={tok}
                  theme={theme}
                  showRuby={showRuby}
                  isSpaceSeparated={isSpaceSeparated}
                  highlightMode={highlightMode}
                  hiddenLevels={hiddenLevelsSet}
                  selected={selectedTitleTokenKey === tokenKey}
                  fontSize={titleFontSize}
                  tokenKey={tokenKey}
                  sentence={titleSentence}
                  sentenceGlobalIndex={TITLE_ANALYSIS_INDEX}
                  paraListIdx={-1}
                  sentIdx={0}
                  tokIdx={tIdx}
                  onPressToken={handleTapToken}
                  onLongPressSentence={handleLongPressSentence}
                />
              );
              if (
                isSpaceSeparated &&
                needsGermanGap(titleSentence.tokens[tIdx - 1], tok)
              ) {
                return (
                  <View
                    key={tokenKey}
                    style={{ marginLeft: Math.round(titleFontSize * 0.22) }}
                  >
                    {rubyNode}
                  </View>
                );
              }
              return <React.Fragment key={tokenKey}>{rubyNode}</React.Fragment>;
            })}
          </View>
        ) : (
          <Text style={[styles.titleOriginal, { color: theme.text }]}>
            {article.title}
          </Text>
        )}

        <LevelDistributionBar
          article={article}
          theme={theme}
          hiddenLevels={settings.hiddenHighlightLevels}
          onToggleLevel={(lvl) => void toggleHighlightLevel(lvl)}
        />

        {/* Compact Whole-Article / Chapter Resumable AI Analysis Bar */}
        {batchSentenceInputs.length > 0 ? (() => {
          const total = batchSentenceInputs.length;
          const done = Math.min(analyzedKeysCount, total);
          const allDone = total > 0 && done >= total && !batchRunning;
          const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
          const actionLabel = allDone
            ? 'Đã phân tích xong'
            : done > 0
              ? `Tiếp tục phân tích (${done}/${total})`
              : 'Phân tích AI cả bài';

          return (
            <View
              style={[
                styles.batchAiCard,
                {
                  backgroundColor: theme.surface,
                  borderColor: allDone ? theme.success + '55' : theme.borderSubtle,
                },
              ]}
            >
              <View style={styles.batchAiTopRow}>
                <View style={styles.batchAiInfo}>
                  <Ionicons
                    name={allDone ? 'checkmark-circle' : 'sparkles-outline'}
                    size={16}
                    color={allDone ? theme.success : theme.primary}
                  />
                  <Text style={[styles.batchAiStatus, { color: theme.text }]}>
                    {batchRunning && batchProgress
                      ? `Đang phân tích câu ${Math.min(batchProgress.completed + 1, total)}/${total} · ${batchProgress.activeKeyLabel || 'Key'}`
                      : `Đã phân tích ${done}/${total} câu`}
                  </Text>
                </View>

                {batchRunning ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={handlePauseBatchAi}
                    style={[
                      styles.batchAiBtn,
                      {
                        backgroundColor: theme.warningBg,
                        borderColor: theme.warning + '55',
                      },
                    ]}
                  >
                    <ActivityIndicator size="small" color={theme.warning} />
                    <Text
                      style={[styles.batchAiBtnText, { color: theme.warning }]}
                    >
                      Tạm dừng
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={allDone}
                    onPress={() => void handleStartBatchAi()}
                    style={[
                      styles.batchAiBtn,
                      {
                        backgroundColor: allDone
                          ? theme.successBg
                          : theme.primaryMuted,
                        borderColor: allDone
                          ? theme.success + '55'
                          : theme.primary + '55',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.batchAiBtnText,
                        { color: allDone ? theme.success : theme.primary },
                      ]}
                    >
                      {hasGeminiKey || allDone ? actionLabel : 'Thêm API Key'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {(batchRunning || (done > 0 && done < total)) ? (
                <View
                  style={[
                    styles.batchProgressTrack,
                    { backgroundColor: theme.surfaceAlt },
                  ]}
                >
                  <View
                    style={[
                      styles.batchProgressFill,
                      {
                        width: `${pct}%`,
                        backgroundColor: allDone
                          ? theme.success
                          : theme.primary,
                      },
                    ]}
                  />
                </View>
              ) : null}

              {batchProgress && batchProgress.savedVocabCount > 0 ? (
                <Text style={[styles.batchAiSub, { color: theme.success }]}>
                  Đã lưu {batchProgress.savedVocabCount} từ mới offline (chạm từ
                  để tra nghĩa ngay).
                </Text>
              ) : null}

              {batchProgress?.status === 'quota_exhausted' ? (
                <Text style={[styles.batchAiSub, { color: theme.warning }]}>
                  Tất cả API key đều đã hết quota hôm nay. Tiến độ {done}/
                  {total} câu đã lưu offline — bấm "Tiếp tục phân tích" sau để
                  chạy tiếp.
                </Text>
              ) : batchProgress?.status === 'paused' && !batchRunning ? (
                <Text style={[styles.batchAiSub, { color: theme.textMuted }]}>
                  Đã tạm dừng. Tiến độ đã được lưu offline.
                </Text>
              ) : batchProgress?.status === 'error' && batchProgress.error ? (
                <Text style={[styles.batchAiSub, { color: theme.danger }]}>
                  {batchProgress.error}
                </Text>
              ) : null}
            </View>
          );
        })() : null}

        <Text style={[styles.tipText, { color: theme.textMuted }]}>
          Chạm từ để tra nghĩa · Ấn giữ từ bất kỳ để phân tích câu.
        </Text>
      </View>
    );
  }, [
    article,
    theme,
    isBookChapter,
    isSpaceSeparated,
    bookInfo,
    titleSentence,
    showRuby,
    highlightMode,
    hiddenLevelsSet,
    selectedTitleTokenKey,
    currentFontSize,
    handleTapToken,
    handleLongPressSentence,
    settings.hiddenHighlightLevels,
    toggleHighlightLevel,
    batchSentenceInputs.length,
    analyzedKeysCount,
    batchRunning,
    batchProgress,
    hasGeminiKey,
    handleStartBatchAi,
    handlePauseBatchAi,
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
      style={[
        styles.container,
        {
          backgroundColor: theme.readerBackground,
        },
      ]}
    >
      <JsStack.Screen options={{ headerShown: false }} />

      {/* Virtualized Paragraph Reader (constant height — header floats above it) */}
      <FlatList
        ref={listRef}
        data={readerItems}
        keyExtractor={keyExtractor}
        renderItem={renderReaderItem}
        ListHeaderComponent={listHeader}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: overlayHeaderHeight + spacing.md },
        ]}
        ItemSeparatorComponent={ParaSeparator}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        updateCellsBatchingPeriod={25}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScroll={handleListScroll}
        scrollEventThrottle={32}
        onMomentumScrollEnd={handleScrollSettled}
        onScrollEndDrag={handleScrollSettled}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
      />

      {/* Absolute-positioned Floating Overlay Header (0px layout shift on FlatList) */}
      <Animated.View
        pointerEvents={headerVisible ? 'auto' : 'none'}
        style={[
          styles.overlayHeader,
          {
            height: overlayHeaderHeight,
            paddingTop: insets.top,
            backgroundColor: theme.surface,
            borderBottomColor: theme.borderSubtle,
            transform: [{ translateY: headerTranslateY }],
          },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.overlayBackBtn}
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="chevron-back" size={26} color={theme.text} />
        </TouchableOpacity>

        <Text
          numberOfLines={1}
          style={[styles.overlayHeaderTitle, { color: theme.text }]}
        >
          {headerScreenTitle}
        </Text>

        <View style={styles.overlayHeaderRight}>
          {!isBookChapter ? (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => void handleToggleRead()}
              hitSlop={8}
              style={styles.overlayActionBtn}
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
          ) : null}
        </View>
      </Animated.View>

      {/* Isolated Bottom Offline TTS Player */}
      <IsolatedTTSBar
        theme={theme}
        player={playerRef.current}
        initialRate={settings.defaultTtsRate}
        fontSize={currentFontSize}
        quickNavOptions={quickNavOptions}
        onSelectFontSize={handleSelectFontSize}
        subscribe={subscribeTts}
        onStopComplete={handleStopComplete}
      />

      {/* Word Dictionary Popup */}
      <WordPopupModal
        visible={Boolean(popupCtx)}
        context={popupCtx}
        theme={theme}
        ttsRate={ttsRateRef.current}
        showHanViet={settings.showHanViet}
        decks={decks}
        defaultDeckId={
          article.language === 'ja'
            ? settings.defaultDeckIdJa
            : article.language === 'de'
              ? settings.defaultDeckIdDe
              : settings.defaultDeckIdZh
        }
        onClose={handleCloseWordPopup}
        onAddToDeck={handleAddToDeck}
        hasCardInDeck={repo ? handleHasCardInDeck : undefined}
        canPrevWord={canPrevWord}
        canNextWord={canNextWord}
        onPrevWord={handlePrevWord}
        onNextWord={handleNextWord}
      />

      {/* Hybrid Sentence Analysis Modal */}
      <SentenceAnalysisModal
        visible={Boolean(analysisTarget)}
        target={analysisTarget}
        analysis={analysisData}
        theme={theme}
        ttsRate={ttsRateRef.current}
        hasGeminiKey={hasGeminiKey}
        aiLoading={aiLoading}
        aiError={aiError}
        canPrevSentence={
          analysisTarget !== null &&
          (hasInteractiveTitle
            ? analysisTarget.sentenceNumber >= 1
            : analysisTarget.sentenceNumber > 1)
        }
        canNextSentence={
          analysisTarget !== null &&
          analysisTarget.sentenceNumber < flattened.length
        }
        onPrevSentence={handlePrevSentence}
        onNextSentence={handleNextSentence}
        onClose={handleCloseAnalysisModal}
        onRunAiAnalysis={() => void handleRunAiAnalysis()}
        onOpenSettings={handleOpenSettings}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    elevation: 4,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  overlayBackBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  overlayHeaderTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  overlayHeaderRight: {
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 4,
  },
  overlayActionBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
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
  titleTokensFlow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
  },
  titleOriginal: {
    fontSize: 23,
    lineHeight: 33,
    fontWeight: '700',
  },
  tipText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  batchAiCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: spacing.xs + 2,
  },
  batchAiTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  batchAiInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  batchAiStatus: {
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  batchAiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  batchAiBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  batchProgressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  batchProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  batchAiSub: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  paraGap: {
    height: spacing.md,
  },
  paragraphCard: {
    paddingVertical: 2,
    paddingHorizontal: 0,
    gap: spacing.sm,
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

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AppRepository,
  AppSettings,
  DEFAULT_SETTINGS,
  initializeAppDatabase,
  pickAndImportLocalPack,
  syncFromFeed,
  SyncResult,
  WordStatus,
} from '../../core';
import { warmUpTts } from '../../core/tts/ttsService';
import { getTheme, ThemeColors } from '../theme';

interface AppContextValue {
  ready: boolean;
  initError: string | null;
  repo: AppRepository | null;
  settings: AppSettings;
  theme: ThemeColors;
  isDark: boolean;
  wordStatuses: Record<string, WordStatus>;
  syncing: boolean;
  lastSyncResult: SyncResult | null;
  syncMessage: string | null;
  dataVersion: number;
  bumpDataVersion: () => void;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  toggleHighlightLevel: (level: string) => Promise<void>;
  setWordStatus: (vocabId: string, status: WordStatus) => Promise<void>;
  refreshWordStatuses: () => Promise<void>;
  syncNow: (overrideUrl?: string, silent?: boolean) => Promise<SyncResult | null>;
  importLocalPack: () => Promise<SyncResult | null>;
  clearSyncMessage: () => void;
  retryInit: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initAttempt, setInitAttempt] = useState(0);
  const [repo, setRepo] = useState<AppRepository | null>(null);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [wordStatuses, setWordStatuses] = useState<Record<string, WordStatus>>({});
  const [syncing, setSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<SyncResult | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const syncingRef = useRef(false);
  const autoSyncedRef = useRef(false);
  const repoRef = useRef<AppRepository | null>(null);
  repoRef.current = repo;

  useEffect(() => {
    void warmUpTts();
  }, []);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const clearSyncMessage = useCallback(() => {
    setSyncMessage(null);
  }, []);

  const runSync = useCallback(
    async (
      targetRepo: AppRepository,
      url: string,
      silent: boolean = false
    ): Promise<SyncResult | null> => {
      if (syncingRef.current) return null;
      const cleanUrl = url.trim();
      if (!cleanUrl) {
        if (!silent) {
          setSyncMessage('Vui lòng nhập URL nguồn báo (Feed URL) trong phần Cài đặt.');
        }
        return null;
      }

      syncingRef.current = true;
      setSyncing(true);
      if (!silent) {
        setSyncMessage('Đang kiểm tra và tải báo mới...');
      }

      try {
        const result = await syncFromFeed(targetRepo, cleanUrl);
        setLastSyncResult(result);
        const latestSettings = await targetRepo.getSettings();
        setSettings(latestSettings);

        if (result.ok) {
          if (result.articlesAdded > 0 || result.packsDownloaded > 0) {
            bumpDataVersion();
            setSyncMessage(
              `Đã cập nhật ${result.packsDownloaded} gói (${result.articlesAdded} bài báo, ${result.vocabAdded} từ vựng).`
            );
          } else if (!silent) {
            setSyncMessage('Nội dung đã mới nhất, không có bài báo mới.');
          }
        } else if (!silent) {
          setSyncMessage(`Lỗi đồng bộ: ${result.error ?? 'Không xác định'}`);
        }

        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const fail: SyncResult = {
          ok: false,
          packsDownloaded: 0,
          articlesAdded: 0,
          vocabAdded: 0,
          skippedPacks: 0,
          error: msg,
          updatedAt: new Date().toISOString(),
        };
        setLastSyncResult(fail);
        if (!silent) {
          setSyncMessage(`Lỗi đồng bộ: ${msg}`);
        }
        return fail;
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [bumpDataVersion]
  );

  useEffect(() => {
    let active = true;
    setInitError(null);

    initializeAppDatabase()
      .then(async ({ repository }) => {
        if (!active) return;
        const [loadedSettings, loadedStatuses] = await Promise.all([
          repository.getSettings(),
          repository.getAllWordStatuses(),
        ]);
        if (!active) return;

        setRepo(repository);
        setSettings(loadedSettings);
        setWordStatuses(loadedStatuses);
        setReady(true);

        // Silent background feed check on boot if auto-sync is enabled
        if (
          !autoSyncedRef.current &&
          loadedSettings.autoSync &&
          loadedSettings.feedUrl.trim().length > 0
        ) {
          autoSyncedRef.current = true;
          void runSync(repository, loadedSettings.feedUrl, true);
        }
      })
      .catch((err) => {
        if (!active) return;
        setInitError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      active = false;
    };
  }, [initAttempt, runSync]);

  const retryInit = useCallback(() => {
    setReady(false);
    setInitError(null);
    setInitAttempt((n) => n + 1);
  }, []);

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>): Promise<AppSettings> => {
      const currentRepo = repoRef.current;
      if (!currentRepo) {
        const merged = { ...settings, ...partial };
        setSettings(merged);
        return merged;
      }
      const next = await currentRepo.updateSettings(partial);
      setSettings(next);
      return next;
    },
    [settings]
  );

  const toggleHighlightLevel = useCallback(
    async (level: string): Promise<void> => {
      const current = settings.hiddenHighlightLevels ?? [];
      const exists = current.includes(level);
      const next = exists
        ? current.filter((l) => l !== level)
        : [...current, level];
      await updateSettings({ hiddenHighlightLevels: next });
    },
    [settings.hiddenHighlightLevels, updateSettings]
  );

  const refreshWordStatuses = useCallback(async () => {
    const currentRepo = repoRef.current;
    if (!currentRepo) return;
    const all = await currentRepo.getAllWordStatuses();
    setWordStatuses(all);
  }, []);

  const setWordStatus = useCallback(async (vocabId: string, status: WordStatus) => {
    const currentRepo = repoRef.current;
    setWordStatuses((prev) => ({ ...prev, [vocabId]: status }));
    if (currentRepo) {
      await currentRepo.setWordStatus(vocabId, status);
      bumpDataVersion();
    }
  }, [bumpDataVersion]);

  const syncNow = useCallback(
    async (overrideUrl?: string, silent: boolean = false) => {
      const currentRepo = repoRef.current;
      if (!currentRepo) return null;
      return runSync(currentRepo, overrideUrl ?? settings.feedUrl, silent);
    },
    [runSync, settings.feedUrl]
  );

  const importLocalPack = useCallback(async () => {
    const currentRepo = repoRef.current;
    if (!currentRepo || syncingRef.current) return null;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const res = await pickAndImportLocalPack(currentRepo);
      if (!res) {
        return null;
      }
      setLastSyncResult(res);
      const latestSettings = await currentRepo.getSettings();
      setSettings(latestSettings);
      if (res.ok) {
        bumpDataVersion();
        setSyncMessage(
          `Đã nhập gói nội bộ: ${res.articlesAdded} bài báo, ${res.vocabAdded} từ vựng.`
        );
      } else {
        setSyncMessage(`Lỗi nhập gói: ${res.error ?? 'File không hợp lệ'}`);
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncMessage(`Lỗi nhập gói: ${msg}`);
      return null;
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [bumpDataVersion]);

  const theme = useMemo(
    () => getTheme(settings.darkMode ? 'dark' : 'light'),
    [settings.darkMode]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      initError,
      repo,
      settings,
      theme,
      isDark: settings.darkMode,
      wordStatuses,
      syncing,
      lastSyncResult,
      syncMessage,
      dataVersion,
      bumpDataVersion,
      updateSettings,
      toggleHighlightLevel,
      setWordStatus,
      refreshWordStatuses,
      syncNow,
      importLocalPack,
      clearSyncMessage,
      retryInit,
    }),
    [
      ready,
      initError,
      repo,
      settings,
      theme,
      wordStatuses,
      syncing,
      lastSyncResult,
      syncMessage,
      dataVersion,
      bumpDataVersion,
      updateSettings,
      toggleHighlightLevel,
      setWordStatus,
      refreshWordStatuses,
      syncNow,
      importLocalPack,
      clearSyncMessage,
      retryInit,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp phải được sử dụng bên trong AppProvider');
  }
  return ctx;
}

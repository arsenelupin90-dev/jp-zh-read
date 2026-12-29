const STOP_EVENT = 'TtsKeepAliveStop';
const NATIVE_STATE_EVENT = 'TtsNativeState';
const DEFAULT_TITLE = 'Đang đọc ngoại ngữ';

export interface NativeTtsStateEvent {
  isPlaying: boolean;
  isPaused: boolean;
  currentIndex: number;
  totalSentences: number;
  repeatAll: boolean;
  reason?: string;
}

type TtsKeepAliveNativeModule = {
  start?: (title: string, subtitle: string) => void;
  update?: (title: string, subtitle: string) => void;
  stop?: () => void;
  startPlayback?: (
    sentences: string[],
    startIndex: number,
    language: string,
    rate: number,
    title: string,
    repeatAll: boolean
  ) => void;
  pausePlayback?: () => void;
  stopPlayback?: () => void;
  jumpTo?: (index: number, autoPlay: boolean) => void;
  setRate?: (rate: number) => void;
  setRepeatAll?: (repeatAll: boolean) => void;
  refreshNotification?: () => void;
};

type EventSubscriptionLike = {
  remove?: () => void;
};

type ReactNativeLike = {
  Platform?: {
    OS?: string;
    Version?: string | number;
  };
  NativeModules?: {
    TtsKeepAlive?: TtsKeepAliveNativeModule;
  };
  DeviceEventEmitter?: {
    addListener?: (
      eventName: string,
      listener: (payload?: unknown) => void
    ) => EventSubscriptionLike;
  };
  PermissionsAndroid?: {
    PERMISSIONS?: {
      POST_NOTIFICATIONS?: string;
    };
    RESULTS?: {
      GRANTED?: string;
    };
    check?: (permission: string) => Promise<boolean>;
    request?: (permission: string) => Promise<string>;
  };
};

let notificationPermissionPromise: Promise<boolean> | null = null;

function getReactNative(): ReactNativeLike | null {
  try {
    // Lazy require keeps Jest Node tests independent of native React Native modules
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native') as ReactNativeLike;
  } catch {
    return null;
  }
}

function getNativeModule(): TtsKeepAliveNativeModule | null {
  const rn = getReactNative();
  if (!rn || rn.Platform?.OS !== 'android') return null;
  return rn.NativeModules?.TtsKeepAlive ?? null;
}

export function hasNativeTtsPlayer(): boolean {
  const mod = getNativeModule();
  return Boolean(mod && typeof mod.startPlayback === 'function');
}

export async function ensureTtsNotificationPermission(): Promise<boolean> {
  const rn = getReactNative();
  if (!rn || rn.Platform?.OS !== 'android') return true;

  const apiLevel = Number(rn.Platform?.Version);
  if (!Number.isFinite(apiLevel) || apiLevel < 33) return true;

  const perms = rn.PermissionsAndroid;
  const postNotifications = perms?.PERMISSIONS?.POST_NOTIFICATIONS;
  if (!perms || !postNotifications || typeof perms.request !== 'function') {
    return true;
  }

  if (notificationPermissionPromise) return notificationPermissionPromise;

  notificationPermissionPromise = (async () => {
    try {
      if (typeof perms.check === 'function') {
        const alreadyGranted = await perms.check(postNotifications);
        if (alreadyGranted) return true;
      }
      const result = await perms.request!(postNotifications);
      return result === (perms.RESULTS?.GRANTED ?? 'granted');
    } catch {
      return false;
    }
  })();

  return notificationPermissionPromise;
}

export function nativeStartPlayback(
  sentences: string[],
  startIndex: number,
  language: string,
  rate: number,
  title: string,
  repeatAll: boolean
): boolean {
  const mod = getNativeModule();
  if (!mod || typeof mod.startPlayback !== 'function') return false;
  try {
    mod.startPlayback(
      sentences,
      startIndex,
      language,
      rate,
      title.trim() || DEFAULT_TITLE,
      repeatAll
    );
    return true;
  } catch {
    return false;
  }
}

export function nativePausePlayback(): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.pausePlayback !== 'function') return;
  try {
    mod.pausePlayback();
  } catch {
    // Ignore native pause errors
  }
}

export function nativeStopPlayback(): void {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    if (typeof mod.stopPlayback === 'function') {
      mod.stopPlayback();
    } else if (typeof mod.stop === 'function') {
      mod.stop();
    }
  } catch {
    // Ignore native stop errors
  }
}

export function nativeJumpTo(index: number, autoPlay: boolean): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.jumpTo !== 'function') return;
  try {
    mod.jumpTo(index, autoPlay);
  } catch {
    // Ignore native jump errors
  }
}

export function nativeSetRate(rate: number): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.setRate !== 'function') return;
  try {
    mod.setRate(rate);
  } catch {
    // Ignore native rate errors
  }
}

export function nativeSetRepeatAll(repeatAll: boolean): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.setRepeatAll !== 'function') return;
  try {
    mod.setRepeatAll(repeatAll);
  } catch {
    // Ignore native repeat errors
  }
}

export function nativeRefreshNotification(): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.refreshNotification !== 'function') return;
  try {
    mod.refreshNotification();
  } catch {
    // Ignore native notification refresh errors
  }
}

export function subscribeNativeTtsState(
  listener: (event: NativeTtsStateEvent) => void
): () => void {
  const rn = getReactNative();
  if (
    !rn ||
    rn.Platform?.OS !== 'android' ||
    typeof rn.DeviceEventEmitter?.addListener !== 'function'
  ) {
    return () => {};
  }

  try {
    const sub = rn.DeviceEventEmitter.addListener(
      NATIVE_STATE_EVENT,
      (payload?: unknown) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as Record<string, unknown>;
        listener({
          isPlaying: Boolean(p.isPlaying),
          isPaused: Boolean(p.isPaused),
          currentIndex: Number(p.currentIndex ?? 0),
          totalSentences: Number(p.totalSentences ?? 0),
          repeatAll: Boolean(p.repeatAll),
          reason: typeof p.reason === 'string' ? p.reason : undefined,
        });
      }
    );
    return () => {
      try {
        sub?.remove?.();
      } catch {
        // Ignore duplicate unsubscribe errors
      }
    };
  } catch {
    return () => {};
  }
}

export function startBackgroundTts(title: string, subtitle: string): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.start !== 'function') return;
  try {
    mod.start(title.trim() || DEFAULT_TITLE, subtitle);
  } catch {
    // Ignore native foreground service errors
  }
}

export function updateBackgroundTts(title: string, subtitle: string): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.update !== 'function') return;
  try {
    mod.update(title.trim() || DEFAULT_TITLE, subtitle);
  } catch {
    // Ignore native foreground service errors
  }
}

export function stopBackgroundTts(): void {
  const mod = getNativeModule();
  if (!mod || typeof mod.stop !== 'function') return;
  try {
    mod.stop();
  } catch {
    // Ignore native foreground service errors
  }
}

export function subscribeBackgroundTtsStop(listener: () => void): () => void {
  const rn = getReactNative();
  if (
    !rn ||
    rn.Platform?.OS !== 'android' ||
    typeof rn.DeviceEventEmitter?.addListener !== 'function'
  ) {
    return () => {};
  }

  try {
    const sub = rn.DeviceEventEmitter.addListener(STOP_EVENT, listener);
    return () => {
      try {
        sub?.remove?.();
      } catch {
        // Ignore duplicate unsubscribe errors
      }
    };
  } catch {
    return () => {};
  }
}

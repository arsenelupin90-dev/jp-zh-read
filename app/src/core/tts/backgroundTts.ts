const STOP_EVENT = 'TtsKeepAliveStop';
const DEFAULT_TITLE = 'Đang đọc ngoại ngữ';

type TtsKeepAliveNativeModule = {
  start?: (title: string, subtitle: string) => void;
  update?: (title: string, subtitle: string) => void;
  stop?: () => void;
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
    addListener?: (eventName: string, listener: () => void) => EventSubscriptionLike;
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

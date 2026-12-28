interface ManifestPermission {
  $: { 'android:name': string };
}

interface ManifestService {
  $: Record<string, string>;
}

interface ManifestDoc {
  manifest: {
    'uses-permission'?: ManifestPermission[];
    application?: Array<{
      service?: ManifestService[];
    }>;
  };
}

interface WithBackgroundTtsPlugin {
  (config: Record<string, unknown>): Record<string, unknown>;
  applyManifestChanges: (doc: ManifestDoc, packageName?: string) => ManifestDoc;
  applyMainApplicationChanges: (
    contents: string,
    packageName?: string,
    language?: string
  ) => string;
  getKotlinSourceFiles: (packageName?: string) => Record<string, string>;
  REQUIRED_PERMISSIONS: string[];
  SERVICE_NAME: string;
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const withBackgroundTts = require('../../../plugins/withBackgroundTts') as WithBackgroundTtsPlugin;

interface MockSpeechOpts {
  language?: string;
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: (err: unknown) => void;
}

const flushMicrotasks = async (count = 10): Promise<void> => {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
};

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

function hasBalancedBraces(source: string): boolean {
  let depth = 0;
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }

  return depth === 0 && !inString && !inBlockComment;
}

describe('backgroundTts native bridge', () => {
  afterEach(() => {
    jest.dontMock('react-native');
    jest.dontMock('expo-speech');
    jest.resetModules();
    jest.restoreAllMocks();
  });

  test('is a graceful no-op in Node/Jest when native TtsKeepAlive module is missing', async () => {
    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 34 },
        NativeModules: {},
        DeviceEventEmitter: {},
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bg = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');

    expect(() => bg.startBackgroundTts('Bài báo', 'Câu 1/3')).not.toThrow();
    expect(() => bg.updateBackgroundTts('Bài báo', 'Câu 2/3')).not.toThrow();
    expect(() => bg.stopBackgroundTts()).not.toThrow();
    const unsub = bg.subscribeBackgroundTtsStop(() => {});
    expect(() => unsub()).not.toThrow();
    await expect(bg.ensureTtsNotificationPermission()).resolves.toBe(true);

    // Also verify when requiring react-native throws completely
    jest.resetModules();
    jest.doMock(
      'react-native',
      () => {
        throw new Error('react-native unavailable');
      },
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bgMissingRn = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');
    expect(() => bgMissingRn.startBackgroundTts('Title', 'Sub')).not.toThrow();
    expect(() => bgMissingRn.updateBackgroundTts('Title', 'Sub')).not.toThrow();
    expect(() => bgMissingRn.stopBackgroundTts()).not.toThrow();
    expect(() => bgMissingRn.subscribeBackgroundTtsStop(() => {})()).not.toThrow();
    await expect(bgMissingRn.ensureTtsNotificationPermission()).resolves.toBe(true);
  });

  test('delegates start/update/stop and DeviceEventEmitter subscription on Android', () => {
    const startMock = jest.fn();
    const updateMock = jest.fn();
    const stopMock = jest.fn();
    const removeMock = jest.fn();
    let capturedEvent: string | null = null;
    let capturedListener: (() => void) | null = null;
    const addListenerMock = jest.fn((eventName: string, listener: () => void) => {
      capturedEvent = eventName;
      capturedListener = listener;
      return { remove: removeMock };
    });

    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 33 },
        NativeModules: {
          TtsKeepAlive: {
            start: startMock,
            update: updateMock,
            stop: stopMock,
          },
        },
        DeviceEventEmitter: {
          addListener: addListenerMock,
        },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bg = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');

    bg.startBackgroundTts('Tin tức Nhật', 'Câu 1/5');
    bg.startBackgroundTts('   ', 'Câu 1/2');
    bg.updateBackgroundTts('Tin tức Nhật', 'Câu 2/5');
    bg.stopBackgroundTts();

    expect(startMock).toHaveBeenNthCalledWith(1, 'Tin tức Nhật', 'Câu 1/5');
    expect(startMock).toHaveBeenNthCalledWith(2, 'Đang đọc ngoại ngữ', 'Câu 1/2');
    expect(updateMock).toHaveBeenCalledWith('Tin tức Nhật', 'Câu 2/5');
    expect(stopMock).toHaveBeenCalledTimes(1);

    const onStop = jest.fn();
    const unsub = bg.subscribeBackgroundTtsStop(onStop);
    expect(addListenerMock).toHaveBeenCalledTimes(1);
    expect(capturedEvent).toBe('TtsKeepAliveStop');
    expect(capturedListener).not.toBeNull();
    addListenerMock.mock.calls[0][1]();
    expect(onStop).toHaveBeenCalledTimes(1);

    unsub();
    expect(removeMock).toHaveBeenCalledTimes(1);
  });

  test('skips native delegation on non-Android platforms', () => {
    const startMock = jest.fn();
    const updateMock = jest.fn();
    const stopMock = jest.fn();
    const addListenerMock = jest.fn();

    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'ios', Version: '17.4' },
        NativeModules: {
          TtsKeepAlive: { start: startMock, update: updateMock, stop: stopMock },
        },
        DeviceEventEmitter: { addListener: addListenerMock },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bg = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');

    bg.startBackgroundTts('Title', 'Câu 1/2');
    bg.updateBackgroundTts('Title', 'Câu 2/2');
    bg.stopBackgroundTts();
    const unsub = bg.subscribeBackgroundTtsStop(() => {});
    unsub();

    expect(startMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(stopMock).not.toHaveBeenCalled();
    expect(addListenerMock).not.toHaveBeenCalled();
  });

  test('ensureTtsNotificationPermission returns true safely off Android or below API 33', async () => {
    const requestIos = jest.fn(() => Promise.resolve('denied'));
    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'ios', Version: '17.0' },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
          RESULTS: { GRANTED: 'granted' },
          request: requestIos,
        },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bgIos = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');
    await expect(bgIos.ensureTtsNotificationPermission()).resolves.toBe(true);
    expect(requestIos).not.toHaveBeenCalled();

    const requestApi32 = jest.fn(() => Promise.resolve('denied'));
    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 32 },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
          RESULTS: { GRANTED: 'granted' },
          request: requestApi32,
        },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bgApi32 = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');
    await expect(bgApi32.ensureTtsNotificationPermission()).resolves.toBe(true);
    expect(requestApi32).not.toHaveBeenCalled();
  });

  test('ensureTtsNotificationPermission requests POST_NOTIFICATIONS at most once on Android API 33+', async () => {
    const checkMock = jest.fn(() => Promise.resolve(false));
    const requestMock = jest.fn(() => Promise.resolve('granted'));

    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 33 },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
          RESULTS: { GRANTED: 'granted' },
          check: checkMock,
          request: requestMock,
        },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bg = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');

    const [r1, r2] = await Promise.all([
      bg.ensureTtsNotificationPermission(),
      bg.ensureTtsNotificationPermission(),
    ]);
    const r3 = await bg.ensureTtsNotificationPermission();

    expect(r1).toBe(true);
    expect(r2).toBe(true);
    expect(r3).toBe(true);
    expect(checkMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');

    // Already granted -> does not prompt
    const checkGranted = jest.fn(() => Promise.resolve(true));
    const requestSkipped = jest.fn(() => Promise.resolve('granted'));
    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 34 },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
          RESULTS: { GRANTED: 'granted' },
          check: checkGranted,
          request: requestSkipped,
        },
      }),
      { virtual: true }
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bgGranted = require('../tts/backgroundTts') as typeof import('../tts/backgroundTts');
    await expect(bgGranted.ensureTtsNotificationPermission()).resolves.toBe(true);
    expect(checkGranted).toHaveBeenCalledTimes(1);
    expect(requestSkipped).not.toHaveBeenCalled();
  });
});

describe('SentenceTTSPlayer backgroundTts integration', () => {
  afterEach(() => {
    jest.dontMock('react-native');
    jest.dontMock('expo-speech');
    jest.resetModules();
    jest.restoreAllMocks();
  });

  function setupIsolatedPlayer() {
    const startMock = jest.fn();
    const updateMock = jest.fn();
    const stopNativeMock = jest.fn();
    const removeSubMock = jest.fn();
    let stopEventListener: (() => void) | null = null;
    const addListenerMock = jest.fn((eventName: string, listener: () => void) => {
      if (eventName === 'TtsKeepAliveStop') {
        stopEventListener = listener;
      }
      return { remove: removeSubMock };
    });

    const capturedSpeechOpts: MockSpeechOpts[] = [];
    const speakMock = jest.fn((_text: string, opts?: MockSpeechOpts) => {
      capturedSpeechOpts.push(opts ?? {});
    });
    const speechStopMock = jest.fn(() => Promise.resolve());

    jest.resetModules();
    jest.doMock(
      'react-native',
      () => ({
        Platform: { OS: 'android', Version: 34 },
        NativeModules: {
          TtsKeepAlive: {
            start: startMock,
            update: updateMock,
            stop: stopNativeMock,
          },
        },
        DeviceEventEmitter: {
          addListener: addListenerMock,
        },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
          RESULTS: { GRANTED: 'granted' },
          check: jest.fn(() => Promise.resolve(true)),
          request: jest.fn(() => Promise.resolve('granted')),
        },
      }),
      { virtual: true }
    );
    jest.doMock('expo-speech', () => ({
      speak: speakMock,
      stop: speechStopMock,
      isSpeakingAsync: jest.fn(() => Promise.resolve(false)),
      getAvailableVoicesAsync: jest.fn(() => Promise.resolve([{ language: 'ja-JP' }])),
    }));

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { SentenceTTSPlayer } = require('../tts/ttsService') as typeof import('../tts/ttsService');

    return {
      player: new SentenceTTSPlayer(),
      startMock,
      updateMock,
      stopNativeMock,
      removeSubMock,
      addListenerMock,
      speakMock,
      capturedSpeechOpts,
      fireNativeStop: () => stopEventListener?.(),
    };
  }

  test('starts on play, updates on advance/next/prev/jumpTo, and keeps service alive during setRate', async () => {
    const ctx = setupIsolatedPlayer();
    const onComplete = jest.fn();

    ctx.player.configure(['一文目。', '二文目。', '三文目。'], 'ja', {
      title: 'Kinh tế Nhật Bản',
      rate: 0.9,
      onComplete,
    });
    // configure() calls stop() internally once; clear initial cleanup
    ctx.stopNativeMock.mockClear();

    ctx.player.play();
    await flushMicrotasks();
    expect(ctx.startMock).toHaveBeenCalledTimes(1);
    expect(ctx.startMock).toHaveBeenCalledWith('Kinh tế Nhật Bản', 'Câu 1/3');
    expect(ctx.addListenerMock).toHaveBeenCalledWith(
      'TtsKeepAliveStop',
      expect.any(Function)
    );
    expect(ctx.capturedSpeechOpts.length).toBe(1);

    // setRate while playing must NOT call stopBackgroundTts or restart
    ctx.capturedSpeechOpts[0].onStart?.();
    ctx.player.setRate(1.25);
    await flushMicrotasks();
    expect(ctx.stopNativeMock).not.toHaveBeenCalled();
    expect(ctx.startMock).toHaveBeenCalledTimes(1);
    expect(ctx.player.getState().rate).toBe(1.25);

    // Sentence advance via onDone updates subtitle to Câu 2/3
    ctx.capturedSpeechOpts[ctx.capturedSpeechOpts.length - 1].onDone?.();
    await flushMicrotasks();
    expect(ctx.updateMock).toHaveBeenLastCalledWith('Kinh tế Nhật Bản', 'Câu 2/3');

    // next() updates subtitle to Câu 3/3
    ctx.player.next();
    await flushMicrotasks();
    expect(ctx.updateMock).toHaveBeenLastCalledWith('Kinh tế Nhật Bản', 'Câu 3/3');

    // prev() updates subtitle back to Câu 2/3
    ctx.player.prev();
    await flushMicrotasks();
    expect(ctx.updateMock).toHaveBeenLastCalledWith('Kinh tế Nhật Bản', 'Câu 2/3');

    // jumpTo(0, true) while playing updates subtitle to Câu 1/3
    ctx.player.jumpTo(0, true);
    await flushMicrotasks();
    expect(ctx.updateMock).toHaveBeenLastCalledWith('Kinh tế Nhật Bản', 'Câu 1/3');

    // Completing final sentence stops background TTS and triggers onComplete
    ctx.player.jumpTo(2, true);
    await flushMicrotasks();
    ctx.capturedSpeechOpts[ctx.capturedSpeechOpts.length - 1].onDone?.();
    expect(ctx.stopNativeMock).toHaveBeenCalledTimes(1);
    expect(ctx.removeSubMock).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(ctx.player.getState().isPlaying).toBe(false);
  });

  test('stops background TTS on pause(), stop(), fatal onError, and TtsKeepAliveStop event', async () => {
    const ctx = setupIsolatedPlayer();
    const onError = jest.fn();

    ctx.player.configure(['一文目。', '二文目。'], 'ja', {
      title: 'Bài đọc thử',
      onError,
    });
    ctx.stopNativeMock.mockClear();

    // pause()
    ctx.player.play();
    await flushMicrotasks();
    ctx.player.pause();
    expect(ctx.stopNativeMock).toHaveBeenCalledTimes(1);
    expect(ctx.removeSubMock).toHaveBeenCalledTimes(1);
    expect(ctx.player.getState().isPaused).toBe(true);
    expect(ctx.player.getState().isPlaying).toBe(false);

    // TtsKeepAliveStop event pauses cleanly
    ctx.player.play();
    await flushMicrotasks();
    ctx.fireNativeStop();
    expect(ctx.stopNativeMock).toHaveBeenCalledTimes(2);
    expect(ctx.removeSubMock).toHaveBeenCalledTimes(2);
    expect(ctx.player.getState().isPaused).toBe(true);
    expect(ctx.player.getState().isPlaying).toBe(false);

    // stop()
    ctx.player.play();
    await flushMicrotasks();
    ctx.player.stop();
    expect(ctx.stopNativeMock).toHaveBeenCalledTimes(3);
    expect(ctx.removeSubMock).toHaveBeenCalledTimes(3);
    expect(ctx.player.getState().isPlaying).toBe(false);
    expect(ctx.player.getState().currentIndex).toBe(0);

    // fatal onError
    ctx.player.play();
    await flushMicrotasks();
    const lastOpts = ctx.capturedSpeechOpts[ctx.capturedSpeechOpts.length - 1];
    lastOpts.onError?.(new Error('synth failed'));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(ctx.stopNativeMock).toHaveBeenCalledTimes(4);
    expect(ctx.removeSubMock).toHaveBeenCalledTimes(4);
    expect(ctx.player.getState().isPlaying).toBe(false);
  });
});

describe('withBackgroundTts Expo config plugin helpers', () => {
  test('applyManifestChanges adds all 4 permissions and foreground service idempotently', () => {
    const manifest: ManifestDoc = {
      manifest: {
        'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }],
        application: [{ service: [] }],
      },
    };

    const once = withBackgroundTts.applyManifestChanges(manifest, 'com.jpzh.newsreader');
    const twice = withBackgroundTts.applyManifestChanges(once, 'com.jpzh.newsreader');

    const perms = (twice.manifest['uses-permission'] ?? []).map((p) => p.$['android:name']);
    for (const required of [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS',
    ]) {
      expect(perms.filter((p) => p === required)).toHaveLength(1);
    }

    const services = twice.manifest.application?.[0]?.service ?? [];
    const matching = services.filter((s) => s.$['android:name'] === '.tts.TtsKeepAliveService');
    expect(matching).toHaveLength(1);
    expect(matching[0].$).toEqual({
      'android:name': '.tts.TtsKeepAliveService',
      'android:exported': 'false',
      'android:stopWithTask': 'true',
      'android:foregroundServiceType': 'mediaPlayback',
    });
  });

  test('applyMainApplicationChanges injects import and package registration once in Kotlin', () => {
    const sampleKt = `package com.example.reader

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage

class MainApplication : Application(), ReactApplication {
  override val reactNativeHost: ReactNativeHost =
    object : ReactNativeHost(this) {
      override fun getPackages(): List<ReactPackage> =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here
        }
    }
}
`;

    const once = withBackgroundTts.applyMainApplicationChanges(
      sampleKt,
      'com.example.reader',
      'kt'
    );
    const twice = withBackgroundTts.applyMainApplicationChanges(
      once,
      'com.example.reader',
      'kt'
    );

    expect(
      countOccurrences(twice, 'import com.example.reader.tts.TtsKeepAlivePackage')
    ).toBe(1);
    expect(countOccurrences(twice, 'add(TtsKeepAlivePackage())')).toBe(1);
    expect(twice).toBe(once);
  });

  test('getKotlinSourceFiles returns valid Kotlin files with balanced braces and required Android/RN APIs', () => {
    const pkg = 'com.jpzh.newsreader';
    const files = withBackgroundTts.getKotlinSourceFiles(pkg);

    expect(Object.keys(files).sort()).toEqual([
      'TtsKeepAliveModule.kt',
      'TtsKeepAlivePackage.kt',
      'TtsKeepAliveService.kt',
    ]);

    for (const [name, src] of Object.entries(files)) {
      expect(src.startsWith(`package ${pkg}.tts`)).toBe(true);
      expect(hasBalancedBraces(src)).toBe(true);
      expect(name).toMatch(/\.kt$/);
    }

    const serviceKt = files['TtsKeepAliveService.kt'];
    expect(serviceKt).toContain('FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK');
    expect(serviceKt).toContain('PARTIAL_WAKE_LOCK');
    expect(serviceKt).toContain('onTaskRemoved');
    expect(serviceKt).toContain('START_NOT_STICKY');
    for (const imp of [
      'import android.app.Notification',
      'import android.app.NotificationChannel',
      'import android.app.NotificationManager',
      'import android.app.PendingIntent',
      'import android.app.Service',
      'import android.content.Context',
      'import android.content.Intent',
      'import android.content.pm.ServiceInfo',
      'import android.media.AudioAttributes',
      'import android.media.AudioFocusRequest',
      'import android.media.AudioManager',
      'import android.os.Build',
      'import android.os.IBinder',
      'import android.os.PowerManager',
      'import androidx.core.app.NotificationCompat',
    ]) {
      expect(serviceKt).toContain(imp);
    }

    const moduleKt = files['TtsKeepAliveModule.kt'];
    for (const imp of [
      'import android.content.Intent',
      'import androidx.core.content.ContextCompat',
      'import com.facebook.react.bridge.ReactApplicationContext',
      'import com.facebook.react.bridge.ReactContextBaseJavaModule',
      'import com.facebook.react.bridge.ReactMethod',
      'import com.facebook.react.modules.core.DeviceEventManagerModule',
    ]) {
      expect(moduleKt).toContain(imp);
    }
    expect(moduleKt).toContain('"TtsKeepAlive"');
    expect(moduleKt).toContain('"TtsKeepAliveStop"');

    const packageKt = files['TtsKeepAlivePackage.kt'];
    for (const imp of [
      'import com.facebook.react.ReactPackage',
      'import com.facebook.react.bridge.NativeModule',
      'import com.facebook.react.bridge.ReactApplicationContext',
      'import com.facebook.react.uimanager.ViewManager',
    ]) {
      expect(packageKt).toContain(imp);
    }
  });
});

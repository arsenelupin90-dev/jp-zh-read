const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withMainApplication,
  withDangerousMod,
} = require('@expo/config-plugins');

const DEFAULT_PACKAGE_NAME = 'com.jpzh.newsreader';
const SERVICE_NAME = '.tts.TtsKeepAliveService';

const REQUIRED_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.WAKE_LOCK',
  'android.permission.POST_NOTIFICATIONS',
];

function applyManifestChanges(manifestDoc) {
  const root =
    manifestDoc && manifestDoc.manifest ? manifestDoc.manifest : manifestDoc;
  if (!root || typeof root !== 'object') {
    return manifestDoc;
  }

  if (!Array.isArray(root['uses-permission'])) {
    root['uses-permission'] = [];
  }
  const permissions = root['uses-permission'];
  const existingPermissions = new Set(
    permissions
      .map((entry) => entry && entry.$ && entry.$['android:name'])
      .filter(Boolean)
  );

  for (const perm of REQUIRED_PERMISSIONS) {
    if (!existingPermissions.has(perm)) {
      permissions.push({
        $: { 'android:name': perm },
      });
      existingPermissions.add(perm);
    }
  }

  if (!Array.isArray(root.application) || root.application.length === 0) {
    root.application = [{}];
  }
  const application = root.application[0];
  if (!Array.isArray(application.service)) {
    application.service = [];
  }

  const desiredServiceAttrs = {
    'android:name': SERVICE_NAME,
    'android:exported': 'false',
    'android:stopWithTask': 'true',
    'android:foregroundServiceType': 'mediaPlayback',
  };

  const existingService = application.service.find(
    (svc) => svc && svc.$ && svc.$['android:name'] === SERVICE_NAME
  );

  if (existingService) {
    existingService.$ = {
      ...existingService.$,
      ...desiredServiceAttrs,
    };
  } else {
    application.service.push({
      $: desiredServiceAttrs,
    });
  }

  return manifestDoc;
}

function getKotlinSourceFiles(packageName = DEFAULT_PACKAGE_NAME) {
  const pkg = packageName || DEFAULT_PACKAGE_NAME;

  const serviceKt = `package ${pkg}.tts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

class TtsKeepAliveService : Service() {

  private var wakeLock: PowerManager.WakeLock? = null
  private var audioManager: AudioManager? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        onStopRequested?.invoke()
        stopServiceAndCleanup()
      }
      ACTION_UPDATE -> {
        val title = intent.getStringExtra(EXTRA_TITLE) ?: DEFAULT_TITLE
        val subtitle = intent.getStringExtra(EXTRA_SUBTITLE) ?: ""
        ensureNotificationChannel()
        val notification = buildNotification(title, subtitle)
        acquireOrRefreshWakeLock()
        if (!isRunning) {
          isRunning = true
          requestAudioFocus()
          startForegroundCompat(notification)
        } else {
          val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          manager?.notify(NOTIF_ID, notification)
        }
      }
      else -> {
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: DEFAULT_TITLE
        val subtitle = intent?.getStringExtra(EXTRA_SUBTITLE) ?: ""
        ensureNotificationChannel()
        val notification = buildNotification(title, subtitle)
        isRunning = true
        acquireOrRefreshWakeLock()
        requestAudioFocus()
        startForegroundCompat(notification)
      }
    }
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    onStopRequested?.invoke()
    stopServiceAndCleanup()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    isRunning = false
    releaseResources()
    super.onDestroy()
  }

  private fun stopServiceAndCleanup() {
    isRunning = false
    releaseResources()
    stopForegroundCompat()
    stopSelf()
  }

  private fun startForegroundCompat(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIF_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      )
    } else {
      startForeground(NOTIF_ID, notification)
    }
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel = NotificationChannel(
        CHANNEL_ID,
        CHANNEL_NAME,
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        setSound(null, null)
        enableVibration(false)
        enableLights(false)
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(title: String, subtitle: String): Notification {
    val resolvedTitle = title.trim().ifEmpty { DEFAULT_TITLE }
    val resolvedSubtitle = subtitle.trim()
    val smallIcon = if (applicationInfo.icon != 0) {
      applicationInfo.icon
    } else {
      android.R.drawable.ic_media_play
    }
    val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }

    val stopIntent = Intent(this, TtsKeepAliveService::class.java).apply {
      action = ACTION_STOP
    }
    val stopPendingIntent = PendingIntent.getService(this, 1, stopIntent, piFlags)

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(smallIcon)
      .setContentTitle(resolvedTitle)
      .setContentText(resolvedSubtitle)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .addAction(android.R.drawable.ic_media_pause, "Dừng", stopPendingIntent)

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    if (launchIntent != null) {
      val contentPendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags)
      builder.setContentIntent(contentPendingIntent)
    }

    return builder.build()
  }

  private fun acquireOrRefreshWakeLock() {
    try {
      if (wakeLock == null) {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG)?.apply {
          setReferenceCounted(false)
        }
      }
      wakeLock?.acquire(WAKE_LOCK_TIMEOUT_MS)
    } catch (_: Throwable) {
      // Ignore wake lock failures on restricted devices
    }
  }

  private fun requestAudioFocus() {
    try {
      val manager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      audioManager = manager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val attributes = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(attributes)
          .setAcceptsDelayedFocusGain(false)
          .setOnAudioFocusChangeListener(audioFocusChangeListener)
          .build()
        audioFocusRequest = request
        manager.requestAudioFocus(request)
      } else {
        @Suppress("DEPRECATION")
        manager.requestAudioFocus(
          audioFocusChangeListener,
          AudioManager.STREAM_MUSIC,
          AudioManager.AUDIOFOCUS_GAIN
        )
      }
    } catch (_: Throwable) {
      // Ignore audio focus failures
    }
  }

  private fun abandonAudioFocus() {
    try {
      val manager = audioManager ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
        audioFocusRequest = null
      } else {
        @Suppress("DEPRECATION")
        manager.abandonAudioFocus(audioFocusChangeListener)
      }
    } catch (_: Throwable) {
      // Ignore audio focus release failures
    } finally {
      audioManager = null
    }
  }

  private fun releaseResources() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {
      // Ignore double-release
    }
    wakeLock = null
    abandonAudioFocus()
  }

  companion object {
    const val CHANNEL_ID = "jpzh_tts_playback"
    const val CHANNEL_NAME = "Phát âm ngoại ngữ"
    const val NOTIF_ID = 4102
    const val ACTION_START = "${pkg}.tts.ACTION_START"
    const val ACTION_UPDATE = "${pkg}.tts.ACTION_UPDATE"
    const val ACTION_STOP = "${pkg}.tts.ACTION_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_SUBTITLE = "subtitle"
    const val DEFAULT_TITLE = "Đang đọc ngoại ngữ"
    private const val WAKE_LOCK_TAG = "JPZHReader:TtsKeepAlive"
    private const val WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L

    @Volatile
    var isRunning: Boolean = false

    @Volatile
    var onStopRequested: (() -> Unit)? = null
  }
}
`;

  const moduleKt = `package ${pkg}.tts

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class TtsKeepAliveModule(
  reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private val stopCallback: () -> Unit = { emitStopEvent() }

  init {
    TtsKeepAliveService.onStopRequested = stopCallback
  }

  override fun getName(): String = "TtsKeepAlive"

  override fun invalidate() {
    if (TtsKeepAliveService.onStopRequested === stopCallback) {
      TtsKeepAliveService.onStopRequested = null
    }
    super.invalidate()
  }

  private fun emitStopEvent() {
    try {
      if (reactApplicationContext.hasActiveReactInstance()) {
        reactApplicationContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("TtsKeepAliveStop", null)
      }
    } catch (_: Throwable) {
      // Ignore if React instance is no longer active
    }
  }

  @ReactMethod
  fun start(title: String, subtitle: String) {
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_START
        putExtra(TtsKeepAliveService.EXTRA_TITLE, title)
        putExtra(TtsKeepAliveService.EXTRA_SUBTITLE, subtitle)
      }
      ContextCompat.startForegroundService(reactApplicationContext, intent)
    } catch (_: Throwable) {
      // Ignore foreground service start restrictions
    }
  }

  @ReactMethod
  fun update(title: String, subtitle: String) {
    if (!TtsKeepAliveService.isRunning) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_UPDATE
        putExtra(TtsKeepAliveService.EXTRA_TITLE, title)
        putExtra(TtsKeepAliveService.EXTRA_SUBTITLE, subtitle)
      }
      reactApplicationContext.startService(intent)
    } catch (_: Throwable) {
      // Ignore update errors when service is stopping
    }
  }

  @ReactMethod
  fun stop() {
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java)
      reactApplicationContext.stopService(intent)
    } catch (_: Throwable) {
      // Ignore stop errors when service is not running
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for React Native NativeEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for React Native NativeEventEmitter compatibility
  }
}
`;

  const packageKt = `package ${pkg}.tts

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class TtsKeepAlivePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(TtsKeepAliveModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

  return {
    'TtsKeepAliveService.kt': serviceKt,
    'TtsKeepAliveModule.kt': moduleKt,
    'TtsKeepAlivePackage.kt': packageKt,
  };
}

function applyMainApplicationChanges(
  contents,
  packageName = DEFAULT_PACKAGE_NAME,
  language = 'kt'
) {
  const pkg = packageName || DEFAULT_PACKAGE_NAME;
  const isJava = language === 'java';
  const importLine = isJava
    ? `import ${pkg}.tts.TtsKeepAlivePackage;`
    : `import ${pkg}.tts.TtsKeepAlivePackage`;

  let updated = contents;

  if (!updated.includes(importLine)) {
    const packageDeclRegex = /^package\s+[^\r\n]+/m;
    if (packageDeclRegex.test(updated)) {
      updated = updated.replace(
        packageDeclRegex,
        (match) => `${match}\n\n${importLine}`
      );
    } else {
      updated = `${importLine}\n${updated}`;
    }
  }

  if (isJava) {
    if (!updated.includes('new TtsKeepAlivePackage()')) {
      const javaPackagesRegex =
        /(List<ReactPackage>\s+packages\s*=\s*new\s+PackageList\(this\)\.getPackages\(\);)/;
      if (javaPackagesRegex.test(updated)) {
        updated = updated.replace(
          javaPackagesRegex,
          `$1\n      packages.add(new TtsKeepAlivePackage());`
        );
      }
    }
  } else if (!updated.includes('add(TtsKeepAlivePackage())')) {
    const ktPackagesRegex = /(PackageList\(this\)\.packages\.apply\s*\{)/;
    if (ktPackagesRegex.test(updated)) {
      updated = updated.replace(
        ktPackagesRegex,
        `$1\n              add(TtsKeepAlivePackage())`
      );
    }
  }

  return updated;
}

function withBackgroundTts(config) {
  const packageName =
    (config.android && config.android.package) || DEFAULT_PACKAGE_NAME;

  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyManifestChanges(cfg.modResults, packageName);
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    cfg.modResults.contents = applyMainApplicationChanges(
      cfg.modResults.contents,
      packageName,
      cfg.modResults.language
    );
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkg = (cfg.android && cfg.android.package) || packageName;
      const packagePath = pkg.replace(/\./g, path.sep);
      const targetDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        packagePath,
        'tts'
      );
      fs.mkdirSync(targetDir, { recursive: true });
      const files = getKotlinSourceFiles(pkg);
      for (const [fileName, source] of Object.entries(files)) {
        fs.writeFileSync(path.join(targetDir, fileName), source, 'utf8');
      }
      return cfg;
    },
  ]);

  return config;
}

withBackgroundTts.applyManifestChanges = applyManifestChanges;
withBackgroundTts.applyMainApplicationChanges = applyMainApplicationChanges;
withBackgroundTts.getKotlinSourceFiles = getKotlinSourceFiles;
withBackgroundTts.REQUIRED_PERMISSIONS = REQUIRED_PERMISSIONS;
withBackgroundTts.SERVICE_NAME = SERVICE_NAME;

module.exports = withBackgroundTts;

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
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Locale
import java.util.UUID

data class NativeTtsStateSnapshot(
  val isPlaying: Boolean,
  val isPaused: Boolean,
  val currentIndex: Int,
  val totalSentences: Int,
  val repeatAll: Boolean,
  val reason: String
)

class TtsKeepAliveService : Service(), TextToSpeech.OnInitListener {

  private val mainHandler = Handler(Looper.getMainLooper())
  private var wakeLock: PowerManager.WakeLock? = null
  private var audioManager: AudioManager? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private var mediaSession: MediaSession? = null
  private var noisyReceiverRegistered = false
  private var audioDeviceCallback: AudioDeviceCallback? = null

  private var tts: TextToSpeech? = null
  private var isTtsReady = false
  private var isInitializingTts = false
  private var pendingSpeak = false
  private var consecutiveErrors = 0
  private var utteranceStarted = false
  private var pausedForTransientFocus = false
  private var startWatchdogRunnable: Runnable? = null
  private var doneWatchdogRunnable: Runnable? = null
  private var retrySpeakRunnable: Runnable? = null
  private var transientResumeRunnable: Runnable? = null

  private var sentences: List<String> = emptyList()
  private var currentIndex: Int = 0
  private var languageTag: String = "ja-JP"
  private var speechRate: Float = 0.9f
  private var currentTitle: String = DEFAULT_TITLE
  private var currentSubtitle: String = ""
  private var repeatAll: Boolean = false
  private var isPlaybackActive: Boolean = false
  private var isLegacyMode: Boolean = false
  private var currentUtteranceId: String = ""

  private val noisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
        if (isPlaybackActive || isRunning) {
          stopPlaybackAndCleanup(reason = "noisy", isPaused = true)
        }
      }
    }
  }

  private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    if (!isPlaybackActive && !isRunning) return@OnAudioFocusChangeListener
    mainHandler.post {
      if (!isPlaybackActive && !isRunning) return@post
      when (focusChange) {
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          // Notification/short audio event: keep service/notification/wakelock alive and auto-resume
          if (!pausedForTransientFocus) {
            pausedForTransientFocus = true
            clearWatchdogs()
            stopNativeTtsOnly()
            transientResumeRunnable?.let { mainHandler.removeCallbacks(it) }
            val resumeTask = Runnable {
              if (pausedForTransientFocus && isPlaybackActive) {
                pausedForTransientFocus = false
                speakCurrentSentence()
              }
            }
            transientResumeRunnable = resumeTask
            mainHandler.postDelayed(resumeTask, TRANSIENT_RESUME_TIMEOUT_MS)
          }
        }
        AudioManager.AUDIOFOCUS_GAIN -> {
          if (pausedForTransientFocus && isPlaybackActive) {
            pausedForTransientFocus = false
            transientResumeRunnable?.let { mainHandler.removeCallbacks(it) }
            transientResumeRunnable = null
            speakCurrentSentence()
          }
        }
        AudioManager.AUDIOFOCUS_LOSS,
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Do NOT kill background reading on stray focus dips; only stop on user Stop, reader exit, or audio disconnect
        }
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START_PLAYBACK -> {
        isLegacyMode = false
        val incomingSentences = pendingSentences ?: emptyList()
        pendingSentences = null
        if (incomingSentences.isEmpty()) {
          stopPlaybackAndCleanup(reason = "stop", isPaused = false)
          return START_NOT_STICKY
        }
        sentences = incomingSentences
        currentIndex = intent.getIntExtra(EXTRA_START_INDEX, 0)
          .coerceIn(0, (sentences.size - 1).coerceAtLeast(0))
        languageTag = intent.getStringExtra(EXTRA_LANGUAGE)?.trim().orEmpty().ifEmpty { "ja-JP" }
        speechRate = intent.getFloatExtra(EXTRA_RATE, 0.9f).coerceIn(0.5f, 2.0f)
        currentTitle = intent.getStringExtra(EXTRA_TITLE)?.trim().orEmpty().ifEmpty { DEFAULT_TITLE }
        repeatAll = intent.getBooleanExtra(EXTRA_REPEAT_ALL, false)
        currentSubtitle = formatSubtitle()

        isPlaybackActive = true
        isRunning = true
        consecutiveErrors = 0
        pausedForTransientFocus = false
        clearWatchdogs()
        ensureNotificationChannel()
        startForegroundCompat(buildNotification(currentTitle, currentSubtitle))
        acquireOrRefreshWakeLock()
        requestAudioFocus()
        registerNoisyReceiver()
        registerAudioDeviceCallback()
        setupOrUpdateMediaSession(playing = true)

        emitState(reason = "play", isPlaying = true, isPaused = false)
        ensureTtsInitializedAndSpeak()
      }

      ACTION_PAUSE -> {
        if (isPlaybackActive || isRunning) {
          stopPlaybackAndCleanup(reason = "pause", isPaused = true)
        } else {
          stopSelf()
        }
      }

      ACTION_STOP -> {
        stopPlaybackAndCleanup(reason = "stop", isPaused = false)
      }

      ACTION_JUMP -> {
        if (sentences.isEmpty()) {
          stopPlaybackAndCleanup(reason = "stop", isPaused = false)
          return START_NOT_STICKY
        }
        currentIndex = intent.getIntExtra(EXTRA_START_INDEX, currentIndex)
          .coerceIn(0, (sentences.size - 1).coerceAtLeast(0))
        val autoPlay = intent.getBooleanExtra(EXTRA_AUTO_PLAY, isPlaybackActive)
        currentSubtitle = formatSubtitle()
        if (autoPlay) {
          isPlaybackActive = true
          isRunning = true
          consecutiveErrors = 0
          pausedForTransientFocus = false
          clearWatchdogs()
          ensureNotificationChannel()
          startForegroundCompat(buildNotification(currentTitle, currentSubtitle))
          acquireOrRefreshWakeLock()
          requestAudioFocus()
          registerNoisyReceiver()
          registerAudioDeviceCallback()
          setupOrUpdateMediaSession(playing = true)
          emitState(reason = "progress", isPlaying = true, isPaused = false)
          ensureTtsInitializedAndSpeak()
        } else {
          updateNotification()
          emitState(reason = "progress", isPlaying = false, isPaused = true)
        }
      }

      ACTION_SET_RATE -> {
        speechRate = intent.getFloatExtra(EXTRA_RATE, speechRate).coerceIn(0.5f, 2.0f)
        try {
          tts?.setSpeechRate(speechRate)
        } catch (_: Throwable) {
          // Ignore TTS rate update errors
        }
        currentSubtitle = formatSubtitle()
        if (isRunning) {
          updateNotification()
        }
        if (isPlaybackActive) {
          clearWatchdogs()
          ensureTtsInitializedAndSpeak()
        }
      }

      ACTION_SET_REPEAT -> {
        repeatAll = intent.getBooleanExtra(EXTRA_REPEAT_ALL, false)
        currentSubtitle = formatSubtitle()
        if (isRunning) {
          updateNotification()
          setupOrUpdateMediaSession(playing = isPlaybackActive)
        }
        emitState(
          reason = "repeat_toggle",
          isPlaying = isPlaybackActive,
          isPaused = !isPlaybackActive && isRunning
        )
      }

      ACTION_REFRESH_NOTIFICATION -> {
        if (isRunning) {
          ensureNotificationChannel()
          val notification = buildNotification(currentTitle, currentSubtitle)
          if (isPlaybackActive) {
            startForegroundCompat(notification)
          } else {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.notify(NOTIF_ID, notification)
          }
        }
      }

      ACTION_UPDATE -> {
        isLegacyMode = true
        currentTitle = intent.getStringExtra(EXTRA_TITLE)?.trim().orEmpty().ifEmpty { DEFAULT_TITLE }
        currentSubtitle = intent.getStringExtra(EXTRA_SUBTITLE) ?: ""
        ensureNotificationChannel()
        val notification = buildNotification(currentTitle, currentSubtitle)
        acquireOrRefreshWakeLock()
        if (!isRunning) {
          isRunning = true
          requestAudioFocus()
          registerNoisyReceiver()
          startForegroundCompat(notification)
        } else {
          val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          manager?.notify(NOTIF_ID, notification)
        }
      }

      else -> {
        isLegacyMode = true
        currentTitle = intent?.getStringExtra(EXTRA_TITLE)?.trim().orEmpty().ifEmpty { DEFAULT_TITLE }
        currentSubtitle = intent?.getStringExtra(EXTRA_SUBTITLE) ?: ""
        ensureNotificationChannel()
        val notification = buildNotification(currentTitle, currentSubtitle)
        isRunning = true
        acquireOrRefreshWakeLock()
        requestAudioFocus()
        registerNoisyReceiver()
        startForegroundCompat(notification)
      }
    }
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    stopPlaybackAndCleanup(reason = "task_removed", isPaused = false)
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    isPlaybackActive = false
    isRunning = false
    pausedForTransientFocus = false
    clearWatchdogs()
    mainHandler.removeCallbacksAndMessages(null)
    stopNativeTtsOnly()
    shutdownNativeTts()
    releaseResources()
    super.onDestroy()
  }

  override fun onInit(status: Int) {
    isInitializingTts = false
    if (status == TextToSpeech.SUCCESS) {
      isTtsReady = true
      configureNativeTts()
      if (pendingSpeak && isPlaybackActive) {
        pendingSpeak = false
        speakCurrentSentence()
      }
    } else {
      isTtsReady = false
      pendingSpeak = false
      mainHandler.post {
        stopPlaybackAndCleanup(reason = "error", isPaused = false)
      }
    }
  }

  private fun configureNativeTts() {
    val engine = tts ?: return
    try {
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      engine.setAudioAttributes(audioAttrs)
    } catch (_: Throwable) {
      // Ignore on older OEM engines
    }

    try {
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {
          if (utteranceId == null || utteranceId != currentUtteranceId) return
          mainHandler.post {
            if (!isPlaybackActive || utteranceId != currentUtteranceId) return@post
            utteranceStarted = true
            consecutiveErrors = 0
            startWatchdogRunnable?.let { mainHandler.removeCallbacks(it) }
            startWatchdogRunnable = null
            val textLen = sentences.getOrNull(currentIndex)?.length ?: 20
            scheduleDoneWatchdog(utteranceId, textLen)
          }
        }

        override fun onDone(utteranceId: String?) {
          if (utteranceId == null || utteranceId != currentUtteranceId) return
          mainHandler.post {
            if (!isPlaybackActive || utteranceId != currentUtteranceId) return@post
            consecutiveErrors = 0
            clearWatchdogs()
            advanceAfterUtteranceDone()
          }
        }

        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
          if (utteranceId == null || utteranceId != currentUtteranceId) return
          mainHandler.post {
            if (!isPlaybackActive || utteranceId != currentUtteranceId) return@post
            handleUtteranceError()
          }
        }

        override fun onError(utteranceId: String?, errorCode: Int) {
          if (utteranceId == null || utteranceId != currentUtteranceId) return
          mainHandler.post {
            if (!isPlaybackActive || utteranceId != currentUtteranceId) return@post
            handleUtteranceError()
          }
        }
      })
    } catch (_: Throwable) {
      // Ignore listener setup failure
    }
  }

  private fun ensureTtsInitializedAndSpeak() {
    if (tts == null && !isInitializingTts) {
      isInitializingTts = true
      pendingSpeak = true
      try {
        tts = TextToSpeech(applicationContext, this)
      } catch (_: Throwable) {
        isInitializingTts = false
        pendingSpeak = false
        stopPlaybackAndCleanup(reason = "error", isPaused = false)
      }
      return
    }
    if (isTtsReady) {
      pendingSpeak = false
      speakCurrentSentence()
    } else {
      pendingSpeak = true
    }
  }

  private fun applyTtsLanguage(engine: TextToSpeech, tag: String) {
    val candidates = mutableListOf<Locale>()
    try {
      candidates.add(Locale.forLanguageTag(tag.replace('_', '-')))
    } catch (_: Throwable) {
      // Ignore malformed tag
    }
    val lower = tag.replace('_', '-').lowercase(Locale.US)
    when {
      lower == "zh-tw" || lower == "zh-hant" -> {
        candidates.add(Locale.TRADITIONAL_CHINESE)
        candidates.add(Locale.SIMPLIFIED_CHINESE)
        candidates.add(Locale.CHINESE)
      }
      lower.startsWith("zh") -> {
        candidates.add(Locale.SIMPLIFIED_CHINESE)
        candidates.add(Locale.CHINESE)
        candidates.add(Locale.TRADITIONAL_CHINESE)
      }
      lower.startsWith("ja") -> {
        candidates.add(Locale.JAPAN)
        candidates.add(Locale.JAPANESE)
      }
      lower.startsWith("de") -> {
        candidates.add(Locale.GERMANY)
        candidates.add(Locale.GERMAN)
      }
    }

    for (loc in candidates) {
      try {
        val result = engine.setLanguage(loc)
        if (
          result != TextToSpeech.LANG_MISSING_DATA &&
          result != TextToSpeech.LANG_NOT_SUPPORTED
        ) {
          return
        }
      } catch (_: Throwable) {
        // Try next fallback locale
      }
    }
  }

  private fun speakCurrentSentence() {
    if (!isPlaybackActive || sentences.isEmpty()) return
    val engine = tts ?: return
    val text = sentences.getOrNull(currentIndex)?.trim().orEmpty()
    if (text.isEmpty()) {
      mainHandler.post { advanceAfterUtteranceDone() }
      return
    }

    currentSubtitle = formatSubtitle()
    updateNotification()
    acquireOrRefreshWakeLock()
    setupOrUpdateMediaSession(playing = true)

    applyTtsLanguage(engine, languageTag)
    try {
      engine.setSpeechRate(speechRate)
      engine.setPitch(1.0f)
    } catch (_: Throwable) {
      // Ignore engine parameter errors
    }

    val utteranceId = UUID.randomUUID().toString()
    currentUtteranceId = utteranceId
    utteranceStarted = false
    clearWatchdogs()
    val params = Bundle().apply {
      putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
      putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)
    }

    try {
      val status = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
      if (status != TextToSpeech.SUCCESS) {
        handleUtteranceError()
      } else {
        scheduleStartWatchdog(utteranceId)
      }
    } catch (_: Throwable) {
      handleUtteranceError()
    }
  }

  private fun clearWatchdogs() {
    startWatchdogRunnable?.let { mainHandler.removeCallbacks(it) }
    startWatchdogRunnable = null
    doneWatchdogRunnable?.let { mainHandler.removeCallbacks(it) }
    doneWatchdogRunnable = null
    retrySpeakRunnable?.let { mainHandler.removeCallbacks(it) }
    retrySpeakRunnable = null
    transientResumeRunnable?.let { mainHandler.removeCallbacks(it) }
    transientResumeRunnable = null
  }

  private fun scheduleStartWatchdog(utteranceId: String) {
    val task = Runnable {
      if (!isPlaybackActive || pausedForTransientFocus || utteranceId != currentUtteranceId || utteranceStarted) {
        return@Runnable
      }
      reinitializeTtsAndRetry()
    }
    startWatchdogRunnable = task
    mainHandler.postDelayed(task, START_WATCHDOG_MS)
  }

  private fun scheduleDoneWatchdog(utteranceId: String, textLength: Int) {
    doneWatchdogRunnable?.let { mainHandler.removeCallbacks(it) }
    val safeRate = speechRate.coerceAtLeast(0.5f)
    val timeoutMs = ((textLength * 450L) / safeRate).toLong().coerceIn(20000L, 120000L)
    val task = Runnable {
      if (!isPlaybackActive || pausedForTransientFocus || utteranceId != currentUtteranceId) {
        return@Runnable
      }
      advanceAfterUtteranceDone()
    }
    doneWatchdogRunnable = task
    mainHandler.postDelayed(task, timeoutMs)
  }

  private fun reinitializeTtsAndRetry() {
    clearWatchdogs()
    stopNativeTtsOnly()
    shutdownNativeTts()
    if (!isPlaybackActive || pausedForTransientFocus) return
    val task = Runnable {
      if (isPlaybackActive && !pausedForTransientFocus) {
        ensureTtsInitializedAndSpeak()
      }
    }
    retrySpeakRunnable = task
    mainHandler.postDelayed(task, 400L)
  }

  private fun handleUtteranceError() {
    clearWatchdogs()
    if (!isPlaybackActive) return
    consecutiveErrors += 1
    when {
      consecutiveErrors < 2 -> {
        reinitializeTtsAndRetry()
      }
      consecutiveErrors < 5 -> {
        advanceAfterUtteranceDone()
      }
      else -> {
        stopPlaybackAndCleanup(reason = "error", isPaused = false)
      }
    }
  }

  private fun advanceAfterUtteranceDone() {
    if (!isPlaybackActive || sentences.isEmpty()) return
    if (currentIndex < sentences.size - 1) {
      currentIndex += 1
      currentSubtitle = formatSubtitle()
      emitState(reason = "progress", isPlaying = true, isPaused = false)
      speakCurrentSentence()
    } else if (repeatAll) {
      currentIndex = 0
      currentSubtitle = formatSubtitle()
      emitState(reason = "repeat", isPlaying = true, isPaused = false)
      speakCurrentSentence()
    } else {
      currentIndex = 0
      stopPlaybackAndCleanup(reason = "complete", isPaused = false)
    }
  }

  private fun stopNativeTtsOnly() {
    pendingSpeak = false
    currentUtteranceId = ""
    try {
      tts?.stop()
    } catch (_: Throwable) {
      // Ignore stop errors
    }
  }

  private fun shutdownNativeTts() {
    isTtsReady = false
    isInitializingTts = false
    try {
      tts?.shutdown()
    } catch (_: Throwable) {
      // Ignore shutdown errors
    } finally {
      tts = null
    }
  }

  private fun stopPlaybackAndCleanup(reason: String, isPaused: Boolean) {
    val wasLegacy = isLegacyMode
    val total = sentences.size
    if (!isPaused && (reason == "stop" || reason == "complete" || reason == "task_removed")) {
      currentIndex = 0
    }
    isPlaybackActive = false
    isRunning = false
    pausedForTransientFocus = false
    clearWatchdogs()
    mainHandler.removeCallbacksAndMessages(null)
    stopNativeTtsOnly()
    releaseResources()
    stopForegroundCompat()

    if (!wasLegacy && total > 0) {
      emitState(reason = reason, isPlaying = false, isPaused = isPaused)
    }
    if (reason == "stop" || reason == "noisy" || reason == "focus_loss" || reason == "pause" || reason == "task_removed" || wasLegacy) {
      onStopRequested?.invoke()
    }
    stopSelf()
  }

  private fun emitState(reason: String, isPlaying: Boolean, isPaused: Boolean) {
    onStateChanged?.invoke(
      NativeTtsStateSnapshot(
        isPlaying = isPlaying,
        isPaused = isPaused,
        currentIndex = currentIndex,
        totalSentences = sentences.size,
        repeatAll = repeatAll,
        reason = reason
      )
    )
  }

  private fun formatSubtitle(): String {
    if (sentences.isEmpty()) return currentSubtitle
    val rateStr = if (speechRate % 1.0f == 0f) {
      "\${speechRate.toInt()}.0x"
    } else {
      String.format(Locale.US, "%.2fx", speechRate).replace(Regex("0+x$"), "x")
    }
    val base = "Câu \${currentIndex + 1}/\${sentences.size} · $rateStr"
    return if (repeatAll) "$base · Lặp lại" else base
  }

  private fun startForegroundCompat(notification: Notification) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIF_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        )
      } else {
        startForeground(NOTIF_ID, notification)
      }
    } catch (_: Throwable) {
      // Fall back without type flag if OEM rejects it
      try {
        startForeground(NOTIF_ID, notification)
      } catch (_: Throwable) {
        // Ignore
      }
    }
  }

  private fun updateNotification() {
    try {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      manager?.notify(NOTIF_ID, buildNotification(currentTitle, currentSubtitle))
    } catch (_: Throwable) {
      // Ignore notify errors
    }
  }

  private fun stopForegroundCompat() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    } catch (_: Throwable) {
      // Ignore stopForeground errors
    }
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel = NotificationChannel(
        CHANNEL_ID,
        CHANNEL_NAME,
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        setSound(null, null)
        enableVibration(false)
        enableLights(false)
        setShowBadge(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      manager.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(title: String, subtitle: String): Notification {
    val resolvedTitle = title.trim().ifEmpty { DEFAULT_TITLE }
    val resolvedSubtitle = subtitle.trim()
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
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(resolvedTitle)
      .setContentText(resolvedSubtitle)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .addAction(android.R.drawable.ic_media_pause, "Dừng", stopPendingIntent)

    mediaSession?.sessionToken?.let { token ->
      try {
        // Attach MediaSession token directly so NotificationCompat stays dependency-free
        builder.extras.putParcelable("android.mediaSession", token)
      } catch (_: Throwable) {
        // Ignore extras error
      }
    }

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    if (launchIntent != null) {
      val contentPendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags)
      builder.setContentIntent(contentPendingIntent)
    }

    return builder.build()
  }

  private fun setupOrUpdateMediaSession(playing: Boolean) {
    try {
      if (mediaSession == null) {
        mediaSession = MediaSession(this, "JPZHTtsSession").apply {
          setCallback(object : MediaSession.Callback() {
            override fun onPause() {
              stopPlaybackAndCleanup(reason = "pause", isPaused = true)
            }

            override fun onStop() {
              stopPlaybackAndCleanup(reason = "stop", isPaused = false)
            }

            override fun onSkipToNext() {
              if (sentences.isEmpty()) return
              if (currentIndex < sentences.size - 1) {
                currentIndex += 1
              } else if (repeatAll) {
                currentIndex = 0
              } else {
                stopPlaybackAndCleanup(reason = "complete", isPaused = false)
                return
              }
              currentSubtitle = formatSubtitle()
              emitState(reason = "progress", isPlaying = true, isPaused = false)
              speakCurrentSentence()
            }

            override fun onSkipToPrevious() {
              if (sentences.isEmpty()) return
              currentIndex = (currentIndex - 1).coerceAtLeast(0)
              currentSubtitle = formatSubtitle()
              emitState(reason = "progress", isPlaying = true, isPaused = false)
              speakCurrentSentence()
            }
          })
          isActive = true
        }
      }

      val metadata = MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, currentSubtitle)
        .build()
      mediaSession?.setMetadata(metadata)

      val stateActions = PlaybackState.ACTION_PAUSE or
        PlaybackState.ACTION_STOP or
        PlaybackState.ACTION_SKIP_TO_NEXT or
        PlaybackState.ACTION_SKIP_TO_PREVIOUS
      val playbackState = PlaybackState.Builder()
        .setActions(stateActions)
        .setState(
          if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_STOPPED,
          PlaybackState.PLAYBACK_POSITION_UNKNOWN,
          speechRate
        )
        .build()
      mediaSession?.setPlaybackState(playbackState)
      mediaSession?.isActive = playing
    } catch (_: Throwable) {
      // Ignore MediaSession failures on stripped ROMs
    }
  }

  private fun releaseMediaSession() {
    try {
      mediaSession?.isActive = false
      mediaSession?.release()
    } catch (_: Throwable) {
      // Ignore release errors
    } finally {
      mediaSession = null
    }
  }

  private fun registerNoisyReceiver() {
    if (noisyReceiverRegistered) return
    try {
      val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      ContextCompat.registerReceiver(
        this,
        noisyReceiver,
        filter,
        ContextCompat.RECEIVER_NOT_EXPORTED
      )
      noisyReceiverRegistered = true
    } catch (_: Throwable) {
      noisyReceiverRegistered = false
    }
  }

  private fun unregisterNoisyReceiver() {
    if (!noisyReceiverRegistered) return
    try {
      unregisterReceiver(noisyReceiver)
    } catch (_: Throwable) {
      // Ignore if already unregistered
    } finally {
      noisyReceiverRegistered = false
    }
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

  private fun isDisconnectableOutputDevice(device: AudioDeviceInfo): Boolean {
    if (!device.isSink) return false
    val type = device.type
    if (
      type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
      type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
      type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
      type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
      type == AudioDeviceInfo.TYPE_USB_HEADSET ||
      type == AudioDeviceInfo.TYPE_USB_DEVICE
    ) {
      return true
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (
        type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
        type == AudioDeviceInfo.TYPE_BLE_SPEAKER
      ) {
        return true
      }
    }
    return false
  }

  private fun registerAudioDeviceCallback() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    if (audioDeviceCallback != null) return
    try {
      val manager = (audioManager ?: getSystemService(Context.AUDIO_SERVICE) as? AudioManager) ?: return
      audioManager = manager
      val callback = object : AudioDeviceCallback() {
        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) {
          val disconnected = removedDevices.any { isDisconnectableOutputDevice(it) }
          if (!disconnected) return
          mainHandler.post {
            if (isPlaybackActive || isRunning) {
              stopPlaybackAndCleanup(reason = "noisy", isPaused = true)
            }
          }
        }
      }
      manager.registerAudioDeviceCallback(callback, mainHandler)
      audioDeviceCallback = callback
    } catch (_: Throwable) {
      audioDeviceCallback = null
    }
  }

  private fun unregisterAudioDeviceCallback() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    val callback = audioDeviceCallback ?: return
    try {
      val manager = audioManager ?: getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      manager?.unregisterAudioDeviceCallback(callback)
    } catch (_: Throwable) {
      // Ignore if already unregistered
    } finally {
      audioDeviceCallback = null
    }
  }

  private fun releaseResources() {
    unregisterNoisyReceiver()
    unregisterAudioDeviceCallback()
    releaseMediaSession()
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
    const val CHANNEL_ID = "jpzh_tts_playback_v2"
    const val CHANNEL_NAME = "Phát âm ngoại ngữ"
    const val NOTIF_ID = 4102
    const val ACTION_START = "${pkg}.tts.ACTION_START"
    const val ACTION_UPDATE = "${pkg}.tts.ACTION_UPDATE"
    const val ACTION_STOP = "${pkg}.tts.ACTION_STOP"
    const val ACTION_START_PLAYBACK = "${pkg}.tts.ACTION_START_PLAYBACK"
    const val ACTION_PAUSE = "${pkg}.tts.ACTION_PAUSE"
    const val ACTION_JUMP = "${pkg}.tts.ACTION_JUMP"
    const val ACTION_SET_RATE = "${pkg}.tts.ACTION_SET_RATE"
    const val ACTION_SET_REPEAT = "${pkg}.tts.ACTION_SET_REPEAT"
    const val ACTION_REFRESH_NOTIFICATION = "${pkg}.tts.ACTION_REFRESH_NOTIFICATION"
    const val EXTRA_TITLE = "title"
    const val EXTRA_SUBTITLE = "subtitle"
    const val EXTRA_START_INDEX = "start_index"
    const val EXTRA_LANGUAGE = "language"
    const val EXTRA_RATE = "rate"
    const val EXTRA_REPEAT_ALL = "repeat_all"
    const val EXTRA_AUTO_PLAY = "auto_play"
    const val DEFAULT_TITLE = "Đang đọc ngoại ngữ"
    private const val WAKE_LOCK_TAG = "JPZHReader:TtsKeepAlive"
    private const val WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L
    private const val START_WATCHDOG_MS = 6000L
    private const val TRANSIENT_RESUME_TIMEOUT_MS = 20000L

    @Volatile
    var isRunning: Boolean = false

    @Volatile
    var pendingSentences: List<String>? = null

    @Volatile
    var onStopRequested: (() -> Unit)? = null

    @Volatile
    var onStateChanged: ((NativeTtsStateSnapshot) -> Unit)? = null
  }
}
`;

  const moduleKt = `package ${pkg}.tts

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule

class TtsKeepAliveModule(
  reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private val stopCallback: () -> Unit = { emitStopEvent() }
  private val stateCallback: (NativeTtsStateSnapshot) -> Unit = { snapshot ->
    emitNativeState(snapshot)
  }

  init {
    TtsKeepAliveService.onStopRequested = stopCallback
    TtsKeepAliveService.onStateChanged = stateCallback
  }

  override fun getName(): String = "TtsKeepAlive"

  override fun invalidate() {
    if (TtsKeepAliveService.onStopRequested === stopCallback) {
      TtsKeepAliveService.onStopRequested = null
    }
    if (TtsKeepAliveService.onStateChanged === stateCallback) {
      TtsKeepAliveService.onStateChanged = null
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

  private fun emitNativeState(snapshot: NativeTtsStateSnapshot) {
    try {
      if (reactApplicationContext.hasActiveReactInstance()) {
        val map = Arguments.createMap().apply {
          putBoolean("isPlaying", snapshot.isPlaying)
          putBoolean("isPaused", snapshot.isPaused)
          putInt("currentIndex", snapshot.currentIndex)
          putInt("totalSentences", snapshot.totalSentences)
          putBoolean("repeatAll", snapshot.repeatAll)
          putString("reason", snapshot.reason)
        }
        reactApplicationContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("TtsNativeState", map)
      }
    } catch (_: Throwable) {
      // Ignore if React instance is no longer active
    }
  }

  @ReactMethod
  fun startPlayback(
    sentences: ReadableArray,
    startIndex: Int,
    language: String,
    rate: Double,
    title: String,
    repeatAll: Boolean
  ) {
    try {
      val list = ArrayList<String>(sentences.size())
      for (i in 0 until sentences.size()) {
        list.add(if (sentences.isNull(i)) "" else sentences.getString(i) ?: "")
      }
      // Pass sentences via companion holder to avoid Android Intent 1MB Binder limit
      TtsKeepAliveService.pendingSentences = list
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_START_PLAYBACK
        putExtra(TtsKeepAliveService.EXTRA_START_INDEX, startIndex)
        putExtra(TtsKeepAliveService.EXTRA_LANGUAGE, language)
        putExtra(TtsKeepAliveService.EXTRA_RATE, rate.toFloat())
        putExtra(TtsKeepAliveService.EXTRA_TITLE, title)
        putExtra(TtsKeepAliveService.EXTRA_REPEAT_ALL, repeatAll)
      }
      ContextCompat.startForegroundService(reactApplicationContext, intent)
    } catch (_: Throwable) {
      TtsKeepAliveService.pendingSentences = null
    }
  }

  @ReactMethod
  fun pausePlayback() {
    if (!TtsKeepAliveService.isRunning) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_PAUSE
      }
      reactApplicationContext.startService(intent)
    } catch (_: Throwable) {
      // Ignore pause errors
    }
  }

  @ReactMethod
  fun stopPlayback() {
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_STOP
      }
      if (TtsKeepAliveService.isRunning) {
        reactApplicationContext.startService(intent)
      } else {
        reactApplicationContext.stopService(intent)
      }
    } catch (_: Throwable) {
      // Ignore stop errors
    }
  }

  @ReactMethod
  fun jumpTo(index: Int, autoPlay: Boolean) {
    if (!TtsKeepAliveService.isRunning && !autoPlay) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_JUMP
        putExtra(TtsKeepAliveService.EXTRA_START_INDEX, index)
        putExtra(TtsKeepAliveService.EXTRA_AUTO_PLAY, autoPlay)
      }
      if (autoPlay && !TtsKeepAliveService.isRunning) {
        ContextCompat.startForegroundService(reactApplicationContext, intent)
      } else {
        reactApplicationContext.startService(intent)
      }
    } catch (_: Throwable) {
      // Ignore jump errors
    }
  }

  @ReactMethod
  fun setRate(rate: Double) {
    if (!TtsKeepAliveService.isRunning) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_SET_RATE
        putExtra(TtsKeepAliveService.EXTRA_RATE, rate.toFloat())
      }
      reactApplicationContext.startService(intent)
    } catch (_: Throwable) {
      // Ignore rate errors
    }
  }

  @ReactMethod
  fun setRepeatAll(repeatAll: Boolean) {
    if (!TtsKeepAliveService.isRunning) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_SET_REPEAT
        putExtra(TtsKeepAliveService.EXTRA_REPEAT_ALL, repeatAll)
      }
      reactApplicationContext.startService(intent)
    } catch (_: Throwable) {
      // Ignore repeat errors
    }
  }

  @ReactMethod
  fun refreshNotification() {
    if (!TtsKeepAliveService.isRunning) return
    try {
      val intent = Intent(reactApplicationContext, TtsKeepAliveService::class.java).apply {
        action = TtsKeepAliveService.ACTION_REFRESH_NOTIFICATION
      }
      reactApplicationContext.startService(intent)
    } catch (_: Throwable) {
      // Ignore notification refresh errors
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
  let injectedPackage = false;

  if (isJava) {
    if (updated.includes('new TtsKeepAlivePackage()')) {
      injectedPackage = true;
    } else {
      const javaPackagesRegex =
        /(List<ReactPackage>\s+packages\s*=\s*new\s+PackageList\(this\)\.getPackages\(\);)/;
      if (javaPackagesRegex.test(updated)) {
        updated = updated.replace(
          javaPackagesRegex,
          `$1\n      packages.add(new TtsKeepAlivePackage());`
        );
        injectedPackage = true;
      }
    }
  } else {
    if (
      updated.includes('add(TtsKeepAlivePackage())') ||
      updated.includes('packages.add(TtsKeepAlivePackage())')
    ) {
      injectedPackage = true;
    } else {
      // RN 0.74+ Kotlin template: PackageList(this).packages.apply { ... }
      const ktApplyRegex = /(PackageList\(this\)\.packages\.apply\s*\{)/;
      // Expo SDK 52 Kotlin template: val packages = PackageList(this).packages
      const ktValRegex = /(val\s+packages\s*=\s*PackageList\(this\)\.packages\b)/;

      if (ktApplyRegex.test(updated)) {
        updated = updated.replace(
          ktApplyRegex,
          `$1\n              add(TtsKeepAlivePackage())`
        );
        injectedPackage = true;
      } else if (ktValRegex.test(updated)) {
        updated = updated.replace(
          ktValRegex,
          `$1\n            packages.add(TtsKeepAlivePackage())`
        );
        injectedPackage = true;
      }
    }
  }

  if (!injectedPackage) {
    throw new Error(
      `withBackgroundTts: Failed to register TtsKeepAlivePackage in MainApplication.${isJava ? 'java' : 'kt'}. Unrecognized PackageList template.`
    );
  }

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

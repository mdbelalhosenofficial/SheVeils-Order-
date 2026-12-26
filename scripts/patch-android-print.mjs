import fs from 'node:fs';
import path from 'node:path';

const pkgPath = path.resolve(process.cwd(), 'package.json');
function cleanSemver(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '').replace(/^v+/i, '');
  const m = s.match(/(\d+(?:\.\d+)*)/);
  return m ? m[1] : '';
}

let appVersion = '3.2.1';
try {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const pkgVer = cleanSemver(pkg?.version);
  if (pkgVer && pkgVer !== '0.0.0') {
    appVersion = pkgVer;
  }
} catch {
  // fallback to default
}

const envVer =
  cleanSemver(process.env.RESOLVED_APP_VERSION) ||
  cleanSemver(process.env.GITHUB_REF_NAME);
if (envVer && envVer !== '0.0.0') {
  appVersion = envVer;
}

const parts = appVersion.split('.').map((n) => Number.parseInt(n, 10) || 0);
const [maj = 3, min = 2, pat = 0] = parts;
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
const runOffset = Number.isFinite(runNumber) && runNumber > 0 ? Math.min(9999, runNumber) : 0;
// 2 digits each for minor and patch + 4 digits for runOffset (strictly > earlier 30250040 scheme)
const computedVersionCode = maj * 100000000 + min * 1000000 + pat * 10000 + runOffset;

// 1. Patch AndroidManifest.xml with VIBRATE, INTERNET, REQUEST_INSTALL_PACKAGES, FileProvider, DutyAlarmReceiver, and ApkInstallReceiver
const manifestPath = path.resolve(
  process.cwd(),
  'android/app/src/main/AndroidManifest.xml',
);

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const permissionsToEnsure = [
    'android.permission.INTERNET',
    'android.permission.VIBRATE',
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.POST_NOTIFICATIONS',
  ];

  const missingPermissions = permissionsToEnsure.filter((perm) => !manifest.includes(perm));
  let extraPermTags = missingPermissions
    .map((perm) => `    <uses-permission android:name="${perm}" />`)
    .join('\n');
  if (!manifest.includes('android.permission.WRITE_EXTERNAL_STORAGE')) {
    const legacyWriteTag =
      '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />';
    extraPermTags = extraPermTags ? `${extraPermTags}\n${legacyWriteTag}` : legacyWriteTag;
  }
  if (extraPermTags) {
    manifest = manifest.replace('<application', `${extraPermTags}\n\n    <application`);
  }

  if (!manifest.includes('androidx.core.content.FileProvider')) {
    const providerTag = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/sheveils_file_paths" />
        </provider>`;
    manifest = manifest.replace('</application>', `${providerTag}\n    </application>`);
  } else {
    manifest = manifest.replace(
      /android:resource="@xml\/file_paths"/g,
      'android:resource="@xml/sheveils_file_paths"',
    );
  }

  if (!manifest.includes('.DutyAlarmReceiver')) {
    const receiverTag = `
        <receiver
            android:name=".DutyAlarmReceiver"
            android:exported="false" />`;
    manifest = manifest.replace('</application>', `${receiverTag}\n    </application>`);
  }

  if (!manifest.includes('.ApkInstallReceiver')) {
    const installReceiverTag = `
        <receiver
            android:name=".ApkInstallReceiver"
            android:exported="false" />`;
    manifest = manifest.replace('</application>', `${installReceiverTag}\n    </application>`);
  }

  if (!manifest.includes('com.google.mlkit.vision.DEPENDENCIES')) {
    const mlkitMetaTag = `
        <meta-data
            android:name="com.google.mlkit.vision.DEPENDENCIES"
            android:value="subject_segment" />`;
    manifest = manifest.replace('</application>', `${mlkitMetaTag}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('[patch-android] Ensured permissions, FileProvider, DutyAlarmReceiver, ApkInstallReceiver, and ML Kit metadata in AndroidManifest.xml.');
}

// 2. Write res/xml/sheveils_file_paths.xml (and file_paths.xml) for APK FileProvider installs
const filePathsDir = path.resolve(process.cwd(), 'android/app/src/main/res/xml');
if (fs.existsSync(path.resolve(process.cwd(), 'android/app/src/main/res'))) {
  fs.mkdirSync(filePathsDir, { recursive: true });
  const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="apk_updates" path="." />
    <files-path name="apk_files" path="." />
    <external-cache-path name="apk_ext_cache" path="." />
    <external-files-path name="apk_ext_files" path="." />
    <external-path name="apk_ext" path="." />
</paths>
`;
  fs.writeFileSync(path.join(filePathsDir, 'sheveils_file_paths.xml'), filePathsXml, 'utf8');
  fs.writeFileSync(path.join(filePathsDir, 'file_paths.xml'), filePathsXml, 'utf8');
  console.log('[patch-android] Wrote res/xml/sheveils_file_paths.xml and file_paths.xml.');
}

// 3. Patch variables.gradle & android/app/build.gradle(.kts) for versionCode, versionName, minSdk >= 24, and ML Kit Subject Segmentation
const varsGradlePath = path.resolve(process.cwd(), 'android/variables.gradle');
if (fs.existsSync(varsGradlePath)) {
  let varsGradle = fs.readFileSync(varsGradlePath, 'utf8');
  varsGradle = varsGradle.replace(/minSdkVersion\s*=\s*(\d+)/, (full, numStr) => {
    const cur = Number.parseInt(numStr, 10) || 0;
    return cur < 24 ? 'minSdkVersion = 24' : full;
  });
  fs.writeFileSync(varsGradlePath, varsGradle, 'utf8');
  console.log('[patch-android] Ensured minSdkVersion >= 24 in android/variables.gradle.');
}

const mlkitDepCoord = 'com.google.android.gms:play-services-mlkit-subject-segmentation:16.0.0-beta1';
for (const gradleRel of ['android/app/build.gradle', 'android/app/build.gradle.kts']) {
  const appGradlePath = path.resolve(process.cwd(), gradleRel);
  if (!fs.existsSync(appGradlePath)) continue;
  let gradle = fs.readFileSync(appGradlePath, 'utf8');
  const existingMatch = gradle.match(/versionCode\s*=?\s*(\d+)/);
  const existingCode = existingMatch ? Number.parseInt(existingMatch[1], 10) : 1;
  const finalVersionCode = Math.max(computedVersionCode, existingCode + 1);
  const isKts = gradleRel.endsWith('.kts');
  gradle = gradle
    .replace(/versionCode\s*=?\s*\d+/, isKts ? `versionCode = ${finalVersionCode}` : `versionCode ${finalVersionCode}`)
    .replace(/versionName\s*=?\s*["'][^"']*["']/, isKts ? `versionName = "${appVersion}"` : `versionName "${appVersion}"`)
    .replace(/minSdk(?:Version)?\s*=?\s*(\d+)/, (full, numStr) => {
      const cur = Number.parseInt(numStr, 10) || 0;
      if (cur >= 24) return full;
      return isKts ? 'minSdk = 24' : full.replace(numStr, '24');
    });

  if (!gradle.includes('play-services-mlkit-subject-segmentation')) {
    const depLine = isKts
      ? `    implementation("${mlkitDepCoord}")`
      : `    implementation '${mlkitDepCoord}'`;
    if (/dependencies\s*\{/.test(gradle)) {
      gradle = gradle.replace(/dependencies\s*\{/, (m) => `${m}\n${depLine}`);
    } else {
      gradle += `\ndependencies {\n${depLine}\n}\n`;
    }
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(
    `[patch-android] Patched ${gradleRel} versionCode=${finalVersionCode}, versionName="${appVersion}", minSdk>=24, ML Kit Subject Segmentation.`,
  );
}

// 4. Write DutyAlarmReceiver.java, ApkInstallReceiver.java & Patch MainActivity.java with bridges
const javaPackageDir = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/sheveils/orders',
);
const mainActivityPath = path.join(javaPackageDir, 'MainActivity.java');

if (!fs.existsSync(mainActivityPath)) {
  console.warn('[patch-android] MainActivity.java not found, skipping:', mainActivityPath);
  process.exit(0);
}

const dutyReceiverSource = `package com.sheveils.orders;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class DutyAlarmReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ID = "sheveils_duty_alerts_v1";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        int notifId = intent.getIntExtra("notifId", 7100);
        if (title == null || title.trim().isEmpty()) return;
        if (body == null) body = "";

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "Duty Shift Alerts",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Upcoming and active duty shift reminders");
                channel.enableVibration(true);
                nm.createNotificationChannel(channel);
            }

            Intent launchIntent = new Intent(context, MainActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent contentPi = PendingIntent.getActivity(context, notifId, launchIntent, piFlags);

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);

            int iconRes = context.getApplicationInfo().icon;
            if (iconRes == 0) {
                iconRes = android.R.drawable.ic_lock_idle_alarm;
            }

            builder.setSmallIcon(iconRes)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setContentIntent(contentPi)
                    .setAutoCancel(true)
                    .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                builder.setCategory(Notification.CATEGORY_REMINDER);
            }

            nm.notify(notifId, builder.build());
        } catch (Exception ignored) {
        }
    }
}
`;

fs.writeFileSync(path.join(javaPackageDir, 'DutyAlarmReceiver.java'), dutyReceiverSource, 'utf8');
console.log('[patch-android] Wrote DutyAlarmReceiver.java.');

const apkInstallReceiverSource = `package com.sheveils.orders;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import java.lang.ref.WeakReference;

public class ApkInstallReceiver extends BroadcastReceiver {
    public interface InstallListener {
        void onInstallResult(int status, String message);
    }

    public static volatile InstallListener activeListener = null;
    public static volatile WeakReference<Activity> activeActivity = null;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmIntent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                confirmIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
            } else {
                confirmIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            }
            if (confirmIntent != null) {
                Activity host = activeActivity != null ? activeActivity.get() : null;
                try {
                    if (host != null && !host.isFinishing() && !host.isDestroyed()) {
                        confirmIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        host.startActivity(confirmIntent);
                    } else {
                        confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                        context.startActivity(confirmIntent);
                    }
                } catch (Exception firstErr) {
                    try {
                        confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(confirmIntent);
                    } catch (Exception secondErr) {
                        InstallListener listener = activeListener;
                        if (listener != null) {
                            listener.onInstallResult(PackageInstaller.STATUS_FAILURE, secondErr.getMessage());
                        }
                    }
                }
            } else {
                InstallListener listener = activeListener;
                if (listener != null) {
                    listener.onInstallResult(PackageInstaller.STATUS_FAILURE, "Missing installer confirmation intent");
                }
            }
            return;
        }

        InstallListener listener = activeListener;
        if (listener != null) {
            listener.onInstallResult(status, message != null ? message : "");
        }
    }
}
`;

fs.writeFileSync(path.join(javaPackageDir, 'ApkInstallReceiver.java'), apkInstallReceiverSource, 'utf8');
console.log('[patch-android] Wrote ApkInstallReceiver.java.');

const javaSource = `package com.sheveils.orders;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.AudioAttributes;
import android.media.ExifInterface;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import com.google.android.gms.common.moduleinstall.InstallStatusListener;
import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallClient;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.android.gms.common.moduleinstall.ModuleInstallStatusUpdate;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenter;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions;
import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String UPDATER_PREFS = "sheveils_updater_prefs";
    private static final String KEY_PENDING_APK_PATH = "pending_apk_path";
    private static final String KEY_PENDING_APK_VER = "pending_apk_version";
    private boolean bridgesAttached = false;
    private WebView activePrintWebView = null;
    private File pendingInstallApk = null;
    private boolean awaitingInstallPermission = false;
    private final AtomicBoolean updateDownloadRunning = new AtomicBoolean(false);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        attachNativeBridges();
    }

    @Override
    public void onStart() {
        super.onStart();
        attachNativeBridges();
    }

    private File getUpdatesDir() {
        File ext = getExternalFilesDir("updates");
        if (ext != null) {
            if (!ext.exists()) ext.mkdirs();
            if (ext.exists() && ext.canWrite()) return ext;
        }
        File internal = new File(getCacheDir(), "updates");
        if (!internal.exists()) internal.mkdirs();
        return internal;
    }

    private void savePendingApk(File apkFile, String versionLabel) {
        pendingInstallApk = apkFile;
        try {
            SharedPreferences prefs = getSharedPreferences(UPDATER_PREFS, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = prefs.edit();
            if (apkFile != null && apkFile.exists()) {
                ed.putString(KEY_PENDING_APK_PATH, apkFile.getAbsolutePath());
                ed.putString(KEY_PENDING_APK_VER, versionLabel != null ? versionLabel : "");
            } else {
                ed.remove(KEY_PENDING_APK_PATH).remove(KEY_PENDING_APK_VER);
            }
            ed.apply();
        } catch (Exception ignored) {
        }
    }

    private File loadPendingApk() {
        if (pendingInstallApk != null && pendingInstallApk.exists()) {
            return pendingInstallApk;
        }
        try {
            SharedPreferences prefs = getSharedPreferences(UPDATER_PREFS, Context.MODE_PRIVATE);
            String path = prefs.getString(KEY_PENDING_APK_PATH, "");
            if (path != null && !path.isEmpty()) {
                File f = new File(path);
                if (f.exists() && f.length() > 500000L) {
                    pendingInstallApk = f;
                    return f;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void clearPendingApk() {
        pendingInstallApk = null;
        awaitingInstallPermission = false;
        try {
            getSharedPreferences(UPDATER_PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .remove(KEY_PENDING_APK_PATH)
                    .remove(KEY_PENDING_APK_VER)
                    .apply();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (awaitingInstallPermission) {
            File apkToInstall = loadPendingApk();
            if (apkToInstall != null && apkToInstall.exists()) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                    awaitingInstallPermission = false;
                    final File ready = apkToInstall;
                    new Thread(() -> launchApkInstaller(ready)).start();
                }
            } else {
                awaitingInstallPermission = false;
            }
        }
    }

    private void attachNativeBridges() {
        if (bridgesAttached) return;
        if (this.getBridge() == null) return;
        WebView webView = this.getBridge().getWebView();
        if (webView == null) return;
        bridgesAttached = true;

        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            String currentSig = vCode + ":" + (pInfo.versionName != null ? pInfo.versionName : "");
            SharedPreferences prefs = getSharedPreferences("sheveils_updater_prefs", Context.MODE_PRIVATE);
            String lastSig = prefs.getString("last_apk_sig", "");
            if (!currentSig.equals(lastSig)) {
                webView.clearCache(true);
                prefs.edit().putString("last_apk_sig", currentSig).apply();
            }
        } catch (Exception ignored) {
        }

        webView.setHapticFeedbackEnabled(true);
        webView.addJavascriptInterface(new AndroidPrintBridge(), "AndroidPrint");
        webView.addJavascriptInterface(new AndroidHapticsBridge(), "AndroidHaptics");
        webView.addJavascriptInterface(new AndroidUpdaterBridge(), "AndroidUpdater");
        webView.addJavascriptInterface(new AndroidDutyAlertBridge(), "AndroidDutyAlert");
        webView.addJavascriptInterface(new AndroidMediaBridge(), "AndroidMedia");
        webView.addJavascriptInterface(new AndroidBgRemoveBridge(), "AndroidBgRemove");
    }

    private void emitBgRemoveState(final JSONObject payload) {
        runOnUiThread(() -> {
            try {
                if (getBridge() == null) return;
                WebView webView = getBridge().getWebView();
                if (webView == null) return;
                String js = "window.__onSheVeilsBgRemoveState && window.__onSheVeilsBgRemoveState(" + payload.toString() + ");";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private void emitBgRemoveSimple(final String state, final int progress, final String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", state);
            obj.put("progress", progress);
            obj.put("message", message != null ? message : "");
            emitBgRemoveState(obj);
        } catch (Exception ignored) {
        }
    }

    private void emitUpdateState(final String state, final int progress, final String message) {
        emitUpdateStateEx(state, progress, message, 0L, 0L);
    }

    private void emitUpdateStateEx(
            final String state,
            final int progress,
            final String message,
            final long downloadedBytes,
            final long totalBytes
    ) {
        runOnUiThread(() -> {
            try {
                if (getBridge() == null) return;
                WebView webView = getBridge().getWebView();
                if (webView == null) return;
                JSONObject payload = new JSONObject();
                payload.put("state", state);
                payload.put("progress", progress);
                payload.put("message", message != null ? message : "");
                if (downloadedBytes > 0) payload.put("downloadedBytes", downloadedBytes);
                if (totalBytes > 0) payload.put("totalBytes", totalBytes);
                String js = "window.__onSheVeilsUpdateState && window.__onSheVeilsUpdateState(" + payload.toString() + ");";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private static String computeFileSha256(File file) {
        if (file == null || !file.exists()) return "";
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString();
        } catch (Exception ex) {
            return "";
        }
    }

    private static Set<String> extractCertSha256Set(PackageInfo pInfo) {
        Set<String> certs = new HashSet<>();
        if (pInfo == null) return certs;
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && pInfo.signingInfo != null) {
                sigs = pInfo.signingInfo.hasMultipleSigners()
                        ? pInfo.signingInfo.getApkContentsSigners()
                        : pInfo.signingInfo.getSigningCertificateHistory();
            }
            if ((sigs == null || sigs.length == 0) && pInfo.signatures != null) {
                sigs = pInfo.signatures;
            }
            if (sigs != null) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                for (Signature sig : sigs) {
                    if (sig == null) continue;
                    byte[] digest = md.digest(sig.toByteArray());
                    StringBuilder sb = new StringBuilder(digest.length * 2);
                    for (byte b : digest) {
                        sb.append(String.format("%02x", b & 0xff));
                    }
                    certs.add(sb.toString());
                }
            }
        } catch (Exception ignored) {
        }
        return certs;
    }

    private static long readVersionCode(PackageInfo pInfo) {
        if (pInfo == null) return 0L;
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pInfo.getLongVersionCode()
                : pInfo.versionCode;
    }

    private String validateApkArchive(File apkFile) {
        if (apkFile == null || !apkFile.exists() || apkFile.length() < 500000L) {
            return "Downloaded APK file is incomplete.";
        }
        try (FileInputStream fis = new FileInputStream(apkFile)) {
            int b0 = fis.read();
            int b1 = fis.read();
            if (b0 != 0x50 || b1 != 0x4B) {
                return "Downloaded file is not a valid APK package.";
            }
        } catch (Exception ex) {
            return "Failed to read downloaded APK.";
        }

        try (ZipFile zip = new ZipFile(apkFile)) {
            ZipEntry manifest = zip.getEntry("AndroidManifest.xml");
            ZipEntry resources = zip.getEntry("resources.arsc");
            ZipEntry dex = zip.getEntry("classes.dex");
            if (manifest == null || resources == null || dex == null) {
                return "APK package is missing required components.";
            }
        } catch (Exception ex) {
            return "APK archive is corrupted or truncated.";
        }

        try {
            PackageManager pm = getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? (PackageManager.GET_SIGNING_CERTIFICATES | PackageManager.GET_SIGNATURES)
                    : PackageManager.GET_SIGNATURES;

            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null) {
                archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), 0);
            }
            if (archiveInfo == null) {
                return "Android cannot parse this APK package.";
            }

            if (!getPackageName().equals(archiveInfo.packageName)) {
                return "Package ID mismatch (" + archiveInfo.packageName + ").";
            }

            PackageInfo installedInfo = pm.getPackageInfo(getPackageName(), flags);
            long archiveCode = readVersionCode(archiveInfo);
            long installedCode = readVersionCode(installedInfo);
            if (archiveCode > 0 && installedCode > 0 && archiveCode < installedCode) {
                return "Cannot downgrade APK (installed build " + installedCode + " > " + archiveCode + ").";
            }

            Set<String> installedCerts = extractCertSha256Set(installedInfo);
            Set<String> archiveCerts = extractCertSha256Set(archiveInfo);
            if (!installedCerts.isEmpty() && !archiveCerts.isEmpty() && Collections.disjoint(installedCerts, archiveCerts)) {
                return "SIGNATURE_MISMATCH";
            }
        } catch (Exception ignored) {
        }

        return null;
    }

    private void launchApkViaFileProvider(final File apkFile) {
        runOnUiThread(() -> {
            try {
                Uri contentUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                emitUpdateState("installing", 100, "");
                startActivity(installIntent);
            } catch (Exception ex) {
                emitUpdateState("error", 0, ex.getMessage() != null ? ex.getMessage() : "Unable to open APK installer");
            }
        });
    }

    private void launchApkInstaller(final File apkFile) {
        if (apkFile == null || !apkFile.exists()) {
            emitUpdateState("error", 0, "APK file not found");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            savePendingApk(apkFile, apkFile.getName());
            awaitingInstallPermission = true;
            runOnUiThread(() -> {
                emitUpdateState("permission_required", 100, "Allow installing unknown apps to continue");
                try {
                    Intent permIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(permIntent);
                } catch (Exception ex) {
                    awaitingInstallPermission = false;
                    emitUpdateState("error", 0, ex.getMessage());
                }
            });
            return;
        }

        savePendingApk(apkFile, apkFile.getName());
        PackageInstaller.Session session = null;
        try {
            PackageInstaller packageInstaller = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                    PackageInstaller.SessionParams.MODE_FULL_INSTALL
            );
            params.setAppPackageName(getPackageName());
            params.setSize(apkFile.length());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                params.setInstallReason(PackageManager.INSTALL_REASON_USER);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            }

            int sessionId = packageInstaller.createSession(params);
            session = packageInstaller.openSession(sessionId);

            try (InputStream in = new BufferedInputStream(new FileInputStream(apkFile));
                 OutputStream out = session.openWrite("SheVeils-update.apk", 0, apkFile.length())) {
                byte[] buffer = new byte[65536];
                int len;
                while ((len = in.read(buffer)) != -1) {
                    out.write(buffer, 0, len);
                }
                session.fsync(out);
            }

            ApkInstallReceiver.activeActivity = new java.lang.ref.WeakReference<>(MainActivity.this);
            ApkInstallReceiver.activeListener = (status, msg) -> {
                ApkInstallReceiver.activeListener = null;
                ApkInstallReceiver.activeActivity = null;
                if (status == PackageInstaller.STATUS_SUCCESS) {
                    clearPendingApk();
                    emitUpdateState("installed", 100, "");
                } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                    // Keep verified APK cached on disk so retrying is instant (0s download)
                    emitUpdateState("cancelled", 0, "Update cancelled");
                } else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                    emitUpdateState("signature_mismatch", 0, msg != null && !msg.isEmpty() ? msg : "Signature conflict with installed app");
                } else if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
                    clearPendingApk();
                    apkFile.delete();
                    emitUpdateState("error", 0, msg != null && !msg.isEmpty() ? msg : "App package appears invalid");
                } else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
                    emitUpdateState("error", 0, "Not enough free storage space to install update");
                } else {
                    launchApkViaFileProvider(apkFile);
                }
            };

            Intent callbackIntent = new Intent(MainActivity.this, ApkInstallReceiver.class);
            callbackIntent.setPackage(getPackageName());
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent statusPi = PendingIntent.getBroadcast(
                    MainActivity.this,
                    sessionId,
                    callbackIntent,
                    piFlags
            );

            emitUpdateState("installing", 100, "");
            session.commit(statusPi.getIntentSender());
        } catch (Exception ex) {
            ApkInstallReceiver.activeListener = null;
            ApkInstallReceiver.activeActivity = null;
            if (session != null) {
                try {
                    session.abandon();
                } catch (Exception ignored) {
                }
            }
            launchApkViaFileProvider(apkFile);
        }
    }

    private static void cleanupOldApks(File dir, String keepName) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f != null && f.isFile() && !f.getName().equals(keepName)) {
                f.delete();
            }
        }
    }

    private static boolean isFatalValidationError(String err) {
        if (err == null) return false;
        return "SIGNATURE_MISMATCH".equals(err)
                || err.startsWith("Cannot downgrade")
                || err.startsWith("Package ID mismatch");
    }

    private void startApkDownloadAndInstall(final String apkUrl, final String fileName, final String expectedSha256) {
        if (apkUrl == null || apkUrl.trim().isEmpty()) {
            emitUpdateState("error", 0, "Invalid APK URL");
            return;
        }
        if (!updateDownloadRunning.compareAndSet(false, true)) {
            return;
        }

        new Thread(() -> {
            try {
                File updatesDir = getUpdatesDir();
                String safeName = (fileName != null && !fileName.trim().isEmpty())
                        ? fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                        : "SheVeils-update.apk";
                if (!safeName.toLowerCase().endsWith(".apk")) {
                    safeName = safeName + ".apk";
                }

                cleanupOldApks(updatesDir, safeName);
                File outFile = new File(updatesDir, safeName);
                File partFile = new File(updatesDir, safeName + ".part");
                String shaNorm = expectedSha256 != null ? expectedSha256.trim().toLowerCase() : "";

                // Fast path: reuse already-downloaded verified APK instantly (0s re-download!)
                if (outFile.exists() && outFile.length() > 500000L) {
                    emitUpdateState("verifying", 100, "");
                    String cachedErr = validateApkArchive(outFile);
                    boolean shaOk = shaNorm.isEmpty() || shaNorm.equals(computeFileSha256(outFile));
                    if (cachedErr == null && shaOk) {
                        launchApkInstaller(outFile);
                        return;
                    }
                    if ("SIGNATURE_MISMATCH".equals(cachedErr)) {
                        emitUpdateState("signature_mismatch", 100, "Signing key mismatch with installed app");
                        return;
                    }
                    outFile.delete();
                }

                String lastError = "Download failed";
                for (int attempt = 1; attempt <= 3; attempt++) {
                    HttpURLConnection conn = null;
                    try {
                        if (partFile.exists()) partFile.delete();
                        emitUpdateStateEx("downloading", 0, "", 0L, 0L);
                        String currentUrl = apkUrl.trim();
                        for (int redirects = 0; redirects < 10; redirects++) {
                            URL url = new URL(currentUrl);
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setInstanceFollowRedirects(false);
                            conn.setConnectTimeout(15000);
                            conn.setReadTimeout(60000);
                            conn.setRequestProperty("User-Agent", "SheVeils-Android-Updater/2.0");
                            conn.setRequestProperty("Accept-Encoding", "identity");
                            conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
                            int code = conn.getResponseCode();
                            if (code == HttpURLConnection.HTTP_MOVED_TEMP
                                    || code == HttpURLConnection.HTTP_MOVED_PERM
                                    || code == HttpURLConnection.HTTP_SEE_OTHER
                                    || code == 307
                                    || code == 308) {
                                String nextLoc = conn.getHeaderField("Location");
                                conn.disconnect();
                                if (nextLoc == null || nextLoc.isEmpty()) break;
                                currentUrl = new URL(url, nextLoc).toString();
                                continue;
                            }
                            break;
                        }

                        int respCode = conn != null ? conn.getResponseCode() : 0;
                        if (conn == null || respCode >= 400) {
                            lastError = "Download failed (" + respCode + ")";
                            if (respCode == 404 || respCode == 403 || respCode == 410) break;
                            continue;
                        }

                        String contentType = conn.getContentType();
                        if (contentType != null && (contentType.toLowerCase().contains("text/html")
                                || contentType.toLowerCase().contains("application/json"))) {
                            lastError = "Invalid APK response received from server";
                            break;
                        }

                        long totalLen = conn.getContentLengthLong();
                        long downloaded = 0;
                        try (InputStream in = new BufferedInputStream(conn.getInputStream());
                             FileOutputStream out = new FileOutputStream(partFile)) {
                            byte[] buf = new byte[65536];
                            int lastPct = -1;
                            int read;
                            while ((read = in.read(buf)) != -1) {
                                out.write(buf, 0, read);
                                downloaded += read;
                                if (totalLen > 0) {
                                    int pct = (int) Math.min(99, (downloaded * 100L) / totalLen);
                                    if (pct != lastPct && (pct % 2 == 0 || pct == 99)) {
                                        lastPct = pct;
                                        emitUpdateStateEx("downloading", pct, "", downloaded, totalLen);
                                    }
                                }
                            }
                            out.flush();
                            out.getFD().sync();
                        }

                        if (totalLen > 0 && downloaded != totalLen) {
                            partFile.delete();
                            lastError = "Download interrupted (" + downloaded + "/" + totalLen + " bytes)";
                            continue;
                        }

                        if (outFile.exists()) outFile.delete();
                        if (!partFile.renameTo(outFile)) {
                            throw new IOException("Failed to finalize downloaded APK");
                        }

                        emitUpdateState("verifying", 100, "");
                        if (!shaNorm.isEmpty()) {
                            String actualSha = computeFileSha256(outFile);
                            if (!shaNorm.equals(actualSha)) {
                                outFile.delete();
                                lastError = "Downloaded APK checksum mismatch";
                                continue;
                            }
                        }

                        String validationError = validateApkArchive(outFile);
                        if ("SIGNATURE_MISMATCH".equals(validationError)) {
                            savePendingApk(outFile, safeName);
                            emitUpdateState("signature_mismatch", 100, "Signing key mismatch with installed app");
                            return;
                        }
                        if (validationError != null) {
                            outFile.delete();
                            lastError = validationError;
                            if (isFatalValidationError(validationError)) {
                                break;
                            }
                            continue;
                        }

                        launchApkInstaller(outFile);
                        return;
                    } catch (Exception ex) {
                        if (partFile.exists()) partFile.delete();
                        lastError = ex.getMessage() != null ? ex.getMessage() : "Download failed";
                    } finally {
                        if (conn != null) conn.disconnect();
                    }

                    try {
                        Thread.sleep(1000L * attempt);
                    } catch (InterruptedException ignored) {
                    }
                }

                emitUpdateState("error", 0, lastError);
            } finally {
                updateDownloadRunning.set(false);
            }
        }).start();
    }

    private class AndroidUpdaterBridge {
        @JavascriptInterface
        public String getAppInfo() {
            try {
                PackageManager pm = getPackageManager();
                PackageInfo pInfo = pm.getPackageInfo(getPackageName(), 0);
                long vCode = readVersionCode(pInfo);
                boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || pm.canRequestPackageInstalls();
                File pending = loadPendingApk();
                String pendingPath = pending != null ? pending.getAbsolutePath() : "";
                String pendingVer = getSharedPreferences(UPDATER_PREFS, Context.MODE_PRIVATE)
                        .getString(KEY_PENDING_APK_VER, "");
                JSONObject obj = new JSONObject();
                obj.put("versionName", pInfo.versionName != null ? pInfo.versionName : "");
                obj.put("versionCode", vCode);
                obj.put("canRequestPackageInstalls", canInstall);
                obj.put("pendingApkReady", pending != null && pending.exists());
                obj.put("pendingApkVersion", pendingVer != null ? pendingVer : "");
                obj.put("pendingApkPath", pendingPath);
                return obj.toString();
            } catch (Exception ex) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void installPendingApk() {
            final File pending = loadPendingApk();
            if (pending == null || !pending.exists()) {
                emitUpdateState("error", 0, "No downloaded APK found");
                return;
            }
            new Thread(() -> launchApkInstaller(pending)).start();
        }

        @JavascriptInterface
        public void openInstallPermissionSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
            runOnUiThread(() -> {
                try {
                    awaitingInstallPermission = true;
                    Intent permIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(permIntent);
                } catch (Exception ex) {
                    awaitingInstallPermission = false;
                    emitUpdateState("error", 0, ex.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void downloadAndInstall(final String apkUrl, final String fileName) {
            startApkDownloadAndInstall(apkUrl, fileName, "");
        }

        @JavascriptInterface
        public void downloadAndInstallVerified(final String apkUrl, final String fileName, final String expectedSha256) {
            startApkDownloadAndInstall(apkUrl, fileName, expectedSha256);
        }

        @JavascriptInterface
        public void openExternalUrl(final String targetUrl) {
            if (targetUrl == null || targetUrl.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl.trim()));
                    browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(browserIntent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void fetchText(final String targetUrl, final String callbackId) {
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    String currentUrl = targetUrl == null ? "" : targetUrl.trim();
                    for (int redirects = 0; redirects < 8; redirects++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(12000);
                        conn.setReadTimeout(12000);
                        conn.setRequestProperty("User-Agent", "SheVeils-Android-Updater/2.0");
                        conn.setRequestProperty("Accept", "application/vnd.github+json, application/atom+xml, application/xml, application/json, text/xml, */*");
                        conn.setRequestProperty("Cache-Control", "no-cache");
                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_TEMP
                                || code == HttpURLConnection.HTTP_MOVED_PERM
                                || code == HttpURLConnection.HTTP_SEE_OTHER
                                || code == 307
                                || code == 308) {
                            String nextLoc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (nextLoc == null || nextLoc.isEmpty()) break;
                            currentUrl = new URL(url, nextLoc).toString();
                            continue;
                        }
                        break;
                    }

                    int status = conn != null ? conn.getResponseCode() : 0;
                    if (conn == null || status >= 400) {
                        dispatchFetchCallback(callbackId, false, status, "", "HTTP " + status);
                        return;
                    }

                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    try (InputStream in = new BufferedInputStream(conn.getInputStream())) {
                        byte[] buf = new byte[8192];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            baos.write(buf, 0, read);
                        }
                    }
                    String text = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                    dispatchFetchCallback(callbackId, true, status, text, "");
                } catch (Exception ex) {
                    dispatchFetchCallback(callbackId, false, 0, "", ex.getMessage() != null ? ex.getMessage() : "Fetch failed");
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }

        private void dispatchFetchCallback(
                final String callbackId,
                final boolean ok,
                final int status,
                final String body,
                final String errorMsg
        ) {
            runOnUiThread(() -> {
                try {
                    if (getBridge() == null) return;
                    WebView webView = getBridge().getWebView();
                    if (webView == null) return;
                    JSONObject payload = new JSONObject();
                    payload.put("callbackId", callbackId != null ? callbackId : "");
                    payload.put("ok", ok);
                    payload.put("status", status);
                    payload.put("body", body != null ? body : "");
                    payload.put("error", errorMsg != null ? errorMsg : "");
                    String js = "window.__onSheVeilsFetchResult && window.__onSheVeilsFetchResult(" + payload.toString() + ");";
                    webView.evaluateJavascript(js, null);
                } catch (Exception ignored) {
                }
            });
        }
    }

    private class AndroidHapticsBridge {
        @JavascriptInterface
        public void trigger(final String kind) {
            try {
                Vibrator vibrator = (Vibrator) MainActivity.this.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator == null || !vibrator.hasVibrator()) return;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();

                    if ("success".equals(kind)) {
                        long[] timings = new long[]{0, 22, 42, 32};
                        int[] amplitudes = new int[]{0, 145, 0, 210};
                        vibrator.vibrate(VibrationEffect.createWaveform(timings, amplitudes, -1), attrs);
                    } else if ("warning".equals(kind)) {
                        long[] timings = new long[]{0, 42, 48, 44};
                        int[] amplitudes = new int[]{0, 220, 0, 220};
                        vibrator.vibrate(VibrationEffect.createWaveform(timings, amplitudes, -1), attrs);
                    } else if ("medium".equals(kind)) {
                        vibrator.vibrate(VibrationEffect.createOneShot(28, 165), attrs);
                    } else {
                        vibrator.vibrate(VibrationEffect.createOneShot(18, 105), attrs);
                    }
                } else {
                    if ("warning".equals(kind)) {
                        vibrator.vibrate(new long[]{0, 40, 45, 40}, -1);
                    } else if ("success".equals(kind)) {
                        vibrator.vibrate(new long[]{0, 22, 40, 30}, -1);
                    } else if ("medium".equals(kind)) {
                        vibrator.vibrate(28);
                    } else {
                        vibrator.vibrate(18);
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    private class AndroidPrintBridge {
        @JavascriptInterface
        public void printHtml(final String html, final String jobName) {
            runOnUiThread(() -> {
                try {
                    WebView printView = new WebView(MainActivity.this);
                    printView.getSettings().setJavaScriptEnabled(false);
                    printView.getSettings().setBlockNetworkLoads(true);
                    printView.getSettings().setLoadsImagesAutomatically(true);
                    printView.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            try {
                                PrintManager printManager = (PrintManager) MainActivity.this.getSystemService(Context.PRINT_SERVICE);
                                if (printManager != null) {
                                    String safeName = (jobName != null && !jobName.trim().isEmpty())
                                            ? jobName.trim()
                                            : "SheVeils-Order-Report";
                                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeName);
                                    PrintAttributes.Builder attrs = new PrintAttributes.Builder()
                                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS);
                                    printManager.print(safeName, adapter, attrs.build());
                                }
                            } catch (Exception ignored) {
                            }
                        }
                    });
                    activePrintWebView = printView;
                    printView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
                } catch (Exception ignored) {
                }
            });
        }
    }

    private class AndroidDutyAlertBridge {
        private static final String PREF_NAME = "sheveils_duty_alarms";
        private static final String KEY_CODES = "scheduled_codes";

        @JavascriptInterface
        public String hasPermission() {
            if (Build.VERSION.SDK_INT < 33) {
                return "granted";
            }
            int granted = ContextCompat.checkSelfPermission(
                    MainActivity.this,
                    Manifest.permission.POST_NOTIFICATIONS
            );
            return granted == PackageManager.PERMISSION_GRANTED ? "granted" : "denied";
        }

        @JavascriptInterface
        public String requestPermission() {
            if (Build.VERSION.SDK_INT < 33) {
                return "granted";
            }
            if ("granted".equals(hasPermission())) {
                return "granted";
            }
            runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.POST_NOTIFICATIONS},
                            4201
                    );
                } catch (Exception ignored) {
                }
            });
            return "prompt";
        }

        @JavascriptInterface
        public void scheduleShift(final int requestCode, final long triggerAtMs, final String title, final String body) {
            if (triggerAtMs <= System.currentTimeMillis() + 1000L) return;
            if (title == null || title.trim().isEmpty()) return;
            try {
                AlarmManager am = (AlarmManager) MainActivity.this.getSystemService(Context.ALARM_SERVICE);
                if (am == null) return;

                Intent intent = new Intent(MainActivity.this, DutyAlarmReceiver.class);
                intent.putExtra("title", title);
                intent.putExtra("body", body != null ? body : "");
                intent.putExtra("notifId", requestCode);

                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, requestCode, intent, flags);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }

                SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
                Set<String> codes = new HashSet<>(prefs.getStringSet(KEY_CODES, new HashSet<>()));
                codes.add(String.valueOf(requestCode));
                prefs.edit().putStringSet(KEY_CODES, codes).apply();
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void cancelAll() {
            try {
                AlarmManager am = (AlarmManager) MainActivity.this.getSystemService(Context.ALARM_SERVICE);
                SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
                Set<String> codes = prefs.getStringSet(KEY_CODES, new HashSet<>());
                if (am != null && codes != null) {
                    int flags = PendingIntent.FLAG_NO_CREATE;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        flags |= PendingIntent.FLAG_IMMUTABLE;
                    }
                    for (String codeStr : codes) {
                        try {
                            int code = Integer.parseInt(codeStr);
                            Intent intent = new Intent(MainActivity.this, DutyAlarmReceiver.class);
                            PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, code, intent, flags);
                            if (pi != null) {
                                am.cancel(pi);
                                pi.cancel();
                            }
                        } catch (Exception ignored) {
                        }
                    }
                }
                prefs.edit().remove(KEY_CODES).apply();
            } catch (Exception ignored) {
            }
        }
    }

    private class AndroidMediaBridge {
        @JavascriptInterface
        public String saveImage(final String base64Data, final String fileName, final String mimeType) {
            try {
                if (base64Data == null || base64Data.trim().isEmpty()) {
                    return "err:Empty image data";
                }
                String cleanBase64 = base64Data.replaceAll("\\\\s+", "");
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) {
                    return "err:Invalid image bytes";
                }

                String safeMime = (mimeType != null && mimeType.startsWith("image/")) ? mimeType : "image/png";
                String safeName = (fileName != null && !fileName.trim().isEmpty())
                        ? fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                        : ("SheVeils-" + System.currentTimeMillis() + ".png");
                if (!safeName.contains(".")) {
                    safeName = safeName + ".png";
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = MainActivity.this.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, safeMime);
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/SheVeils");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);

                    Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    Uri itemUri = resolver.insert(collection, values);
                    if (itemUri == null) {
                        return "err:Could not create gallery entry";
                    }

                    try (OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out == null) {
                            resolver.delete(itemUri, null, null);
                            return "err:Could not open gallery stream";
                        }
                        out.write(bytes);
                        out.flush();
                    } catch (Exception writeEx) {
                        resolver.delete(itemUri, null, null);
                        throw writeEx;
                    }

                    values.clear();
                    values.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(itemUri, values, null, null);
                    return "ok:" + safeName;
                } else {
                    File picsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                    File albumDir = new File(picsDir, "SheVeils");
                    if (!albumDir.exists() && !albumDir.mkdirs()) {
                        return "err:Could not create Pictures/SheVeils folder";
                    }
                    File outFile = new File(albumDir, safeName);
                    if (outFile.exists()) {
                        int dot = safeName.lastIndexOf('.');
                        String base = dot > 0 ? safeName.substring(0, dot) : safeName;
                        String ext = dot > 0 ? safeName.substring(dot) : ".png";
                        outFile = new File(albumDir, base + "-" + System.currentTimeMillis() + ext);
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(
                            MainActivity.this,
                            new String[]{outFile.getAbsolutePath()},
                            new String[]{safeMime},
                            null
                    );
                    return "ok:" + outFile.getName();
                }
            } catch (Exception ex) {
                String msg = ex.getMessage();
                return "err:" + (msg != null && !msg.isEmpty() ? msg : "Save failed");
            }
        }
    }

    private static Bitmap decodeBitmapWithExif(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return null;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inScaled = false;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (bmp == null) return null;

        try (ByteArrayInputStream bis = new ByteArrayInputStream(bytes)) {
            ExifInterface exif = new ExifInterface(bis);
            int orientation = exif.getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
            );
            Matrix matrix = new Matrix();
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) {
                matrix.postRotate(90f);
            } else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) {
                matrix.postRotate(180f);
            } else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) {
                matrix.postRotate(270f);
            } else if (orientation == ExifInterface.ORIENTATION_FLIP_HORIZONTAL) {
                matrix.postScale(-1f, 1f);
            } else if (orientation == ExifInterface.ORIENTATION_FLIP_VERTICAL) {
                matrix.postScale(1f, -1f);
            } else {
                return bmp.getConfig() == Bitmap.Config.ARGB_8888
                        ? bmp
                        : bmp.copy(Bitmap.Config.ARGB_8888, false);
            }
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), matrix, true);
            if (rotated != bmp) bmp.recycle();
            return rotated.getConfig() == Bitmap.Config.ARGB_8888
                    ? rotated
                    : rotated.copy(Bitmap.Config.ARGB_8888, false);
        } catch (Exception ignored) {
            return bmp.getConfig() == Bitmap.Config.ARGB_8888
                    ? bmp
                    : bmp.copy(Bitmap.Config.ARGB_8888, false);
        }
    }

    private String savePngBytesToGallery(byte[] bytes, String fileName) throws Exception {
        String safeName = (fileName != null && !fileName.trim().isEmpty())
                ? fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                : ("SheVeils-Cutout-" + System.currentTimeMillis() + ".png");
        if (!safeName.toLowerCase().endsWith(".png")) {
            safeName = safeName + ".png";
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = MainActivity.this.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/SheVeils");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);

            Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            Uri itemUri = resolver.insert(collection, values);
            if (itemUri == null) {
                throw new IOException("Could not create gallery entry");
            }

            try (OutputStream out = resolver.openOutputStream(itemUri)) {
                if (out == null) {
                    resolver.delete(itemUri, null, null);
                    throw new IOException("Could not open gallery stream");
                }
                out.write(bytes);
                out.flush();
            } catch (Exception writeEx) {
                resolver.delete(itemUri, null, null);
                throw writeEx;
            }

            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(itemUri, values, null, null);
            return safeName;
        } else {
            File picsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
            File albumDir = new File(picsDir, "SheVeils");
            if (!albumDir.exists() && !albumDir.mkdirs()) {
                throw new IOException("Could not create Pictures/SheVeils folder");
            }
            File outFile = new File(albumDir, safeName);
            if (outFile.exists()) {
                int dot = safeName.lastIndexOf('.');
                String base = dot > 0 ? safeName.substring(0, dot) : safeName;
                outFile = new File(albumDir, base + "-" + System.currentTimeMillis() + ".png");
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            MediaScannerConnection.scanFile(
                    MainActivity.this,
                    new String[]{outFile.getAbsolutePath()},
                    new String[]{"image/png"},
                    null
            );
            return outFile.getName();
        }
    }

    private class AndroidBgRemoveBridge {
        private File getCutoutDir() {
            File dir = new File(getCacheDir(), "bg_cutouts");
            if (!dir.exists()) dir.mkdirs();
            return dir;
        }

        @JavascriptInterface
        public boolean hasBridge() {
            return true;
        }

        @JavascriptInterface
        public void removeBackground(final String rawBase64) {
            if (rawBase64 == null || rawBase64.trim().isEmpty()) {
                emitBgRemoveSimple("error", 0, "Empty image data");
                return;
            }
            new Thread(() -> {
                Bitmap srcBitmap = null;
                SubjectSegmenter segmenter = null;
                try {
                    emitBgRemoveSimple("checking", 5, "Checking ML Kit model...");
                    String clean = rawBase64;
                    int comma = clean.indexOf(',');
                    if (comma >= 0) clean = clean.substring(comma + 1);
                    clean = clean.replaceAll("\\\\s+", "");
                    byte[] imgBytes = Base64.decode(clean, Base64.DEFAULT);
                    srcBitmap = decodeBitmapWithExif(imgBytes);
                    if (srcBitmap == null) {
                        emitBgRemoveSimple("error", 0, "Could not decode image");
                        return;
                    }

                    // Keep lossless exact-resolution original cached for final Gallery PNG export
                    File origFile = new File(getCutoutDir(), "orig_active.png");
                    try (FileOutputStream fos = new FileOutputStream(origFile)) {
                        srcBitmap.compress(Bitmap.CompressFormat.PNG, 100, fos);
                        fos.flush();
                    }

                    SubjectSegmenterOptions options = new SubjectSegmenterOptions.Builder()
                            .enableForegroundConfidenceMask()
                            .build();
                    segmenter = SubjectSegmentation.getClient(options);

                    final Bitmap targetBitmap = srcBitmap;
                    final SubjectSegmenter activeSegmenter = segmenter;
                    final ModuleInstallClient installClient = ModuleInstall.getClient(MainActivity.this);

                    installClient.areModulesAvailable(activeSegmenter)
                            .addOnSuccessListener(availResp -> {
                                if (availResp.areModulesAvailable()) {
                                    runSegmentation(activeSegmenter, targetBitmap);
                                    return;
                                }

                                emitBgRemoveSimple("downloading", 0, "Downloading ML Kit Subject Segmentation...");
                                final AtomicBoolean handled = new AtomicBoolean(false);
                                final InstallStatusListener[] listenerHolder = new InstallStatusListener[1];
                                InstallStatusListener listener = update -> {
                                    int st = update.getInstallState();
                                    if (st == ModuleInstallStatusUpdate.InstallState.STATE_DOWNLOADING) {
                                        ModuleInstallStatusUpdate.ProgressInfo info = update.getProgressInfo();
                                        int pct = 0;
                                        long got = 0L;
                                        long tot = 0L;
                                        if (info != null) {
                                            got = info.getBytesDownloaded();
                                            tot = info.getTotalBytesToDownload();
                                            if (tot > 0L) {
                                                pct = (int) Math.min(99L, (got * 100L) / tot);
                                            }
                                        }
                                        try {
                                            JSONObject obj = new JSONObject();
                                            obj.put("state", "downloading");
                                            obj.put("progress", pct);
                                            obj.put("bytesDownloaded", got);
                                            obj.put("totalBytes", tot);
                                            obj.put("message", tot > 0L ? ("Downloading model " + pct + "%") : "Downloading model...");
                                            emitBgRemoveState(obj);
                                        } catch (Exception ignored) {
                                        }
                                    } else if (st == ModuleInstallStatusUpdate.InstallState.STATE_COMPLETED) {
                                        if (listenerHolder[0] != null) {
                                            installClient.unregisterListener(listenerHolder[0]);
                                        }
                                        if (handled.compareAndSet(false, true)) {
                                            runSegmentation(activeSegmenter, targetBitmap);
                                        }
                                    } else if (st == ModuleInstallStatusUpdate.InstallState.STATE_FAILED
                                            || st == ModuleInstallStatusUpdate.InstallState.STATE_CANCELED) {
                                        if (listenerHolder[0] != null) {
                                            installClient.unregisterListener(listenerHolder[0]);
                                        }
                                        if (handled.compareAndSet(false, true)) {
                                            safeCloseAndRecycle(activeSegmenter, targetBitmap);
                                            emitBgRemoveSimple("error", 0, "Model download failed or cancelled");
                                        }
                                    }
                                };
                                listenerHolder[0] = listener;

                                ModuleInstallRequest installReq = ModuleInstallRequest.newBuilder()
                                        .addApi(activeSegmenter)
                                        .setListener(listener)
                                        .build();

                                installClient.installModules(installReq)
                                        .addOnSuccessListener(installResp -> {
                                            if (installResp.areModulesAlreadyInstalled()) {
                                                installClient.unregisterListener(listener);
                                                if (handled.compareAndSet(false, true)) {
                                                    runSegmentation(activeSegmenter, targetBitmap);
                                                }
                                            }
                                        })
                                        .addOnFailureListener(err -> {
                                            installClient.unregisterListener(listener);
                                            if (handled.compareAndSet(false, true)) {
                                                safeCloseAndRecycle(activeSegmenter, targetBitmap);
                                                emitBgRemoveSimple("error", 0, err.getMessage() != null ? err.getMessage() : "Module install failed");
                                            }
                                        });
                            })
                            .addOnFailureListener(err -> {
                                safeCloseAndRecycle(activeSegmenter, targetBitmap);
                                emitBgRemoveSimple("error", 0, err.getMessage() != null ? err.getMessage() : "Model check failed");
                            });
                } catch (Exception ex) {
                    safeCloseAndRecycle(segmenter, srcBitmap);
                    emitBgRemoveSimple("error", 0, ex.getMessage() != null ? ex.getMessage() : "Background removal failed");
                }
            }).start();
        }

        private void safeCloseAndRecycle(SubjectSegmenter segmenter, Bitmap bitmap) {
            if (segmenter != null) {
                try {
                    segmenter.close();
                } catch (Exception ignored) {
                }
            }
            if (bitmap != null && !bitmap.isRecycled()) {
                bitmap.recycle();
            }
        }

        private void runSegmentation(final SubjectSegmenter segmenter, final Bitmap srcBitmap) {
            emitBgRemoveSimple("processing", 95, "Segmenting subject...");
            try {
                InputImage inputImage = InputImage.fromBitmap(srcBitmap, 0);
                segmenter.process(inputImage)
                        .addOnSuccessListener(result -> new Thread(() -> {
                            Bitmap maskBmp = null;
                            Bitmap previewMaskBmp = null;
                            try {
                                FloatBuffer maskBuf = result.getForegroundConfidenceMask();
                                int w = srcBitmap.getWidth();
                                int h = srcBitmap.getHeight();
                                if (maskBuf == null || w <= 0 || h <= 0) {
                                    emitBgRemoveSimple("error", 0, "Empty confidence mask returned");
                                    return;
                                }
                                maskBuf.rewind();
                                int total = w * h;
                                int[] maskPixels = new int[total];
                                for (int i = 0; i < total; i++) {
                                    float conf = maskBuf.hasRemaining() ? maskBuf.get() : 0f;
                                    if (Float.isNaN(conf) || conf < 0f) conf = 0f;
                                    else if (conf > 1f) conf = 1f;
                                    int alpha = Math.round(conf * 255f);
                                    // Pure white RGB with soft confidence alpha (native destination-in mask format)
                                    maskPixels[i] = (alpha << 24) | 0x00FFFFFF;
                                }

                                maskBmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                                maskBmp.setPixels(maskPixels, 0, w, 0, 0, w, h);

                                // Save exact full-resolution soft-alpha mask to cache
                                File maskFile = new File(getCutoutDir(), "mask_active.png");
                                try (FileOutputStream fos = new FileOutputStream(maskFile)) {
                                    maskBmp.compress(Bitmap.CompressFormat.PNG, 100, fos);
                                    fos.flush();
                                }

                                // Prepare WebView-safe preview mask PNG (max 1600px edge for fast editing without OOM)
                                int maxEdge = Math.max(w, h);
                                if (maxEdge > 1600) {
                                    float scale = 1600f / maxEdge;
                                    int pw = Math.max(16, Math.round(w * scale));
                                    int ph = Math.max(16, Math.round(h * scale));
                                    previewMaskBmp = Bitmap.createScaledBitmap(maskBmp, pw, ph, true);
                                } else {
                                    previewMaskBmp = maskBmp;
                                }

                                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                                previewMaskBmp.compress(Bitmap.CompressFormat.PNG, 100, baos);
                                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

                                JSONObject obj = new JSONObject();
                                obj.put("state", "done");
                                obj.put("progress", 100);
                                obj.put("width", w);
                                obj.put("height", h);
                                obj.put("maskDataUrl", "data:image/png;base64," + b64);
                                emitBgRemoveState(obj);
                            } catch (Exception ex) {
                                emitBgRemoveSimple("error", 0, ex.getMessage() != null ? ex.getMessage() : "Mask processing failed");
                            } finally {
                                if (previewMaskBmp != null && previewMaskBmp != maskBmp && !previewMaskBmp.isRecycled()) {
                                    previewMaskBmp.recycle();
                                }
                                if (maskBmp != null && !maskBmp.isRecycled()) {
                                    maskBmp.recycle();
                                }
                                safeCloseAndRecycle(segmenter, srcBitmap);
                            }
                        }).start())
                        .addOnFailureListener(err -> {
                            safeCloseAndRecycle(segmenter, srcBitmap);
                            emitBgRemoveSimple("error", 0, err.getMessage() != null ? err.getMessage() : "Subject segmentation failed");
                        });
            } catch (Exception ex) {
                safeCloseAndRecycle(segmenter, srcBitmap);
                emitBgRemoveSimple("error", 0, ex.getMessage() != null ? ex.getMessage() : "Segmentation error");
            }
        }

        @JavascriptInterface
        public void saveTransparentPng(final String fileName, final String editedMaskBase64) {
            new Thread(() -> {
                Bitmap origBmp = null;
                Bitmap maskRaw = null;
                Bitmap maskScaled = null;
                Bitmap outBmp = null;
                try {
                    File origFile = new File(getCutoutDir(), "orig_active.png");
                    if (!origFile.exists()) {
                        emitBgRemoveSimple("error", 0, "Original full-resolution photo not found");
                        return;
                    }
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                    origBmp = BitmapFactory.decodeFile(origFile.getAbsolutePath(), opts);
                    if (origBmp == null) {
                        emitBgRemoveSimple("error", 0, "Failed to read cached original photo");
                        return;
                    }

                    if (editedMaskBase64 != null && !editedMaskBase64.trim().isEmpty()) {
                        String clean = editedMaskBase64;
                        int comma = clean.indexOf(',');
                        if (comma >= 0) clean = clean.substring(comma + 1);
                        clean = clean.replaceAll("\\\\s+", "");
                        byte[] maskBytes = Base64.decode(clean, Base64.DEFAULT);
                        maskRaw = BitmapFactory.decodeByteArray(maskBytes, 0, maskBytes.length, opts);
                    } else {
                        File maskFile = new File(getCutoutDir(), "mask_active.png");
                        if (maskFile.exists()) {
                            maskRaw = BitmapFactory.decodeFile(maskFile.getAbsolutePath(), opts);
                        }
                    }

                    if (maskRaw == null) {
                        emitBgRemoveSimple("error", 0, "Alpha mask not found");
                        return;
                    }

                    int w = origBmp.getWidth();
                    int h = origBmp.getHeight();
                    if (maskRaw.getWidth() != w || maskRaw.getHeight() != h) {
                        maskScaled = Bitmap.createScaledBitmap(maskRaw, w, h, true);
                    } else {
                        maskScaled = maskRaw;
                    }

                    int total = w * h;
                    int[] origPx = new int[total];
                    int[] maskPx = new int[total];
                    origBmp.getPixels(origPx, 0, w, 0, 0, w, h);
                    maskScaled.getPixels(maskPx, 0, w, 0, 0, w, h);

                    for (int i = 0; i < total; i++) {
                        int origA = (origPx[i] >>> 24) & 0xFF;
                        int maskA = (maskPx[i] >>> 24) & 0xFF;
                        int finalA = (origA * maskA) / 255;
                        origPx[i] = (finalA << 24) | (origPx[i] & 0x00FFFFFF);
                    }

                    outBmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    outBmp.setPixels(origPx, 0, w, 0, 0, w, h);

                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    outBmp.compress(Bitmap.CompressFormat.PNG, 100, baos);
                    String savedName = savePngBytesToGallery(baos.toByteArray(), fileName);

                    JSONObject obj = new JSONObject();
                    obj.put("state", "saved");
                    obj.put("progress", 100);
                    obj.put("fileName", savedName);
                    obj.put("width", w);
                    obj.put("height", h);
                    emitBgRemoveState(obj);
                } catch (Exception ex) {
                    emitBgRemoveSimple("error", 0, ex.getMessage() != null ? ex.getMessage() : "Gallery save failed");
                } finally {
                    if (maskScaled != null && maskScaled != maskRaw && !maskScaled.isRecycled()) {
                        maskScaled.recycle();
                    }
                    if (maskRaw != null && !maskRaw.isRecycled()) {
                        maskRaw.recycle();
                    }
                    if (origBmp != null && !origBmp.isRecycled()) {
                        origBmp.recycle();
                    }
                    if (outBmp != null && !outBmp.isRecycled()) {
                        outBmp.recycle();
                    }
                }
            }).start();
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
console.log('[patch-android] Patched MainActivity.java with Print, Haptics, Updater, DutyAlert, Media, and ML Kit BgRemove bridges.');

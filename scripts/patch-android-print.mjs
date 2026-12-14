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
const computedVersionCode = maj * 10000000 + min * 100000 + pat * 10000 + runOffset;

// 1. Patch AndroidManifest.xml with VIBRATE, INTERNET, REQUEST_INSTALL_PACKAGES, and FileProvider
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
  if (missingPermissions.length > 0) {
    const tags = missingPermissions
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    manifest = manifest.replace('<application', `${tags}\n\n    <application`);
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
  }

  if (!manifest.includes('.DutyAlarmReceiver')) {
    const receiverTag = `
        <receiver
            android:name=".DutyAlarmReceiver"
            android:exported="false" />`;
    manifest = manifest.replace('</application>', `${receiverTag}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('[patch-android] Ensured permissions, FileProvider, and DutyAlarmReceiver in AndroidManifest.xml.');
}

// 2. Write res/xml/sheveils_file_paths.xml for APK FileProvider installs
const filePathsDir = path.resolve(process.cwd(), 'android/app/src/main/res/xml');
if (fs.existsSync(path.resolve(process.cwd(), 'android/app/src/main/res'))) {
  fs.mkdirSync(filePathsDir, { recursive: true });
  const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="apk_updates" path="." />
    <files-path name="apk_files" path="." />
    <external-cache-path name="apk_ext_cache" path="." />
</paths>
`;
  fs.writeFileSync(path.join(filePathsDir, 'sheveils_file_paths.xml'), filePathsXml, 'utf8');
  console.log('[patch-android] Wrote res/xml/sheveils_file_paths.xml.');
}

// 3. Patch android/app/build.gradle(.kts) versionCode & versionName so APK upgrades always succeed in-place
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
    .replace(/versionName\s*=?\s*["'][^"']*["']/, isKts ? `versionName = "${appVersion}"` : `versionName "${appVersion}"`);
  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(
    `[patch-android] Patched ${gradleRel} versionCode=${finalVersionCode}, versionName="${appVersion}".`,
  );
}

// 4. Write DutyAlarmReceiver.java & Patch MainActivity.java with bridges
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

const javaSource = `package com.sheveils.orders;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private boolean bridgesAttached = false;
    private WebView activePrintWebView = null;
    private File pendingInstallApk = null;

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

    @Override
    public void onResume() {
        super.onResume();
        if (pendingInstallApk != null && pendingInstallApk.exists()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                File apkToInstall = pendingInstallApk;
                pendingInstallApk = null;
                launchApkInstaller(apkToInstall);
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
    }

    private void emitUpdateState(final String state, final int progress, final String message) {
        runOnUiThread(() -> {
            try {
                if (getBridge() == null) return;
                WebView webView = getBridge().getWebView();
                if (webView == null) return;
                String safeMsg = message == null
                        ? ""
                        : message.replace("\\\\", "\\\\\\\\").replace("'", "\\\\'").replace("\\n", " ");
                String js = "window.__onSheVeilsUpdateState && window.__onSheVeilsUpdateState({"
                        + "state:'" + state + "',"
                        + "progress:" + progress + ","
                        + "message:'" + safeMsg + "'"
                        + "});";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private void launchApkInstaller(final File apkFile) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                    pendingInstallApk = apkFile;
                    emitUpdateState("permission_required", 100, "Allow installing unknown apps to continue");
                    Intent permIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(permIntent);
                    return;
                }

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
                emitUpdateState("error", 0, ex.getMessage());
            }
        });
    }

    private class AndroidUpdaterBridge {
        @JavascriptInterface
        public void downloadAndInstall(final String apkUrl, final String fileName) {
            if (apkUrl == null || apkUrl.trim().isEmpty()) {
                emitUpdateState("error", 0, "Invalid APK URL");
                return;
            }
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    emitUpdateState("downloading", 0, "");
                    String currentUrl = apkUrl.trim();
                    for (int redirects = 0; redirects < 6; redirects++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "SheVeils-Android-Updater");
                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_TEMP
                                || code == HttpURLConnection.HTTP_MOVED_PERM
                                || code == HttpURLConnection.HTTP_SEE_OTHER
                                || code == 307
                                || code == 308) {
                            String nextLoc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (nextLoc == null || nextLoc.isEmpty()) break;
                            currentUrl = nextLoc;
                            continue;
                        }
                        break;
                    }

                    if (conn == null || conn.getResponseCode() >= 400) {
                        int errCode = conn != null ? conn.getResponseCode() : 0;
                        emitUpdateState("error", 0, "Download failed (" + errCode + ")");
                        return;
                    }

                    String contentType = conn.getContentType();
                    if (contentType != null && contentType.toLowerCase().contains("text/html")) {
                        emitUpdateState("error", 0, "Invalid APK response (HTML page received)");
                        return;
                    }

                    long totalLen = conn.getContentLengthLong();
                    File updatesDir = new File(getCacheDir(), "updates");
                    if (!updatesDir.exists()) updatesDir.mkdirs();
                    String safeName = (fileName != null && !fileName.trim().isEmpty())
                            ? fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                            : "SheVeils-update.apk";
                    File outFile = new File(updatesDir, safeName);

                    try (InputStream in = new BufferedInputStream(conn.getInputStream());
                         FileOutputStream out = new FileOutputStream(outFile)) {
                        byte[] buf = new byte[16384];
                        long downloaded = 0;
                        int lastPct = -1;
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            out.write(buf, 0, read);
                            downloaded += read;
                            if (totalLen > 0) {
                                int pct = (int) Math.min(99, (downloaded * 100L) / totalLen);
                                if (pct != lastPct && (pct % 5 == 0 || pct == 99)) {
                                    lastPct = pct;
                                    emitUpdateState("downloading", pct, "");
                                }
                            }
                        }
                        out.flush();
                    }

                    boolean validApk = false;
                    if (outFile.exists() && outFile.length() > 100000L) {
                        try (FileInputStream fis = new FileInputStream(outFile)) {
                            int b0 = fis.read();
                            int b1 = fis.read();
                            validApk = (b0 == 0x50 && b1 == 0x4B);
                        }
                    }

                    if (!validApk) {
                        outFile.delete();
                        emitUpdateState("error", 0, "Invalid APK download");
                        return;
                    }

                    launchApkInstaller(outFile);
                } catch (Exception ex) {
                    emitUpdateState("error", 0, ex.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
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
                    for (int redirects = 0; redirects < 6; redirects++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(12000);
                        conn.setReadTimeout(12000);
                        conn.setRequestProperty("User-Agent", "SheVeils-Android-Updater");
                        conn.setRequestProperty("Accept", "application/vnd.github+json, application/atom+xml, application/xml, text/xml, */*");
                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_TEMP
                                || code == HttpURLConnection.HTTP_MOVED_PERM
                                || code == HttpURLConnection.HTTP_SEE_OTHER
                                || code == 307
                                || code == 308) {
                            String nextLoc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (nextLoc == null || nextLoc.isEmpty()) break;
                            currentUrl = nextLoc;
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
}
`;

fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
console.log('[patch-android] Patched MainActivity.java with Print, Haptics, Updater, and DutyAlert bridges.');

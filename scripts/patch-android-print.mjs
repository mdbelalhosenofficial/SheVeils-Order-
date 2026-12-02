import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve(
  process.cwd(),
  'android/app/src/main/AndroidManifest.xml',
);

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android.permission.VIBRATE')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-permission android:name="android.permission.VIBRATE" />\n\n    <application',
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('[patch-android-print] Added VIBRATE permission to AndroidManifest.xml.');
  }
}

const mainActivityPath = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/sheveils/orders/MainActivity.java',
);

if (!fs.existsSync(mainActivityPath)) {
  console.warn('[patch-android-print] MainActivity.java not found, skipping:', mainActivityPath);
  process.exit(0);
}

const javaSource = `package com.sheveils.orders;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean bridgesAttached = false;
    private WebView activePrintWebView = null;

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

    private void attachNativeBridges() {
        if (bridgesAttached) return;
        if (this.getBridge() == null) return;
        WebView webView = this.getBridge().getWebView();
        if (webView == null) return;
        bridgesAttached = true;
        webView.setHapticFeedbackEnabled(true);
        webView.addJavascriptInterface(new AndroidPrintBridge(), "AndroidPrint");
        webView.addJavascriptInterface(new AndroidHapticsBridge(), "AndroidHaptics");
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
}
`;

fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
console.log('[patch-android-print] Patched MainActivity.java with native PrintManager and Vibrator Haptics bridges.');

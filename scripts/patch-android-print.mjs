import fs from 'node:fs';
import path from 'node:path';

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
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean printBridgeAttached = false;
    private WebView activePrintWebView = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        attachPrintBridge();
    }

    @Override
    public void onStart() {
        super.onStart();
        attachPrintBridge();
    }

    private void attachPrintBridge() {
        if (printBridgeAttached) return;
        if (this.getBridge() == null) return;
        WebView webView = this.getBridge().getWebView();
        if (webView == null) return;
        printBridgeAttached = true;
        webView.addJavascriptInterface(new AndroidPrintBridge(), "AndroidPrint");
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
console.log('[patch-android-print] Patched MainActivity.java with native PrintManager bridge.');

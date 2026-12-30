package com.sheveils.orders;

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

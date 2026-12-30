import React from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  GITHUB_LATEST_RELEASE_PAGE,
  openInstallPermissionSettingsNative,
  openLatestReleaseInBrowser,
  type AppUpdateInfo,
} from '@/lib/appUpdater';
import { triggerHaptic } from '@/lib/haptics';
import { isNativeApp } from '@/lib/native';

interface AppUpdateSectionProps {
  lang: 'bn' | 'en';
  currentVersion: string;
  currentVersionCode: number;
  updateInfo: AppUpdateInfo | null;
  checkingUpdate: boolean;
  downloadingUpdate: boolean;
  verifyingUpdate: boolean;
  downloadProgress: number;
  downloadBytesLabel: string;
  pendingApkCached: boolean;
  updateIssueReason: string | null;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
}

export const AppUpdateSection: React.FC<AppUpdateSectionProps> = ({
  lang,
  currentVersion,
  currentVersionCode,
  updateInfo,
  checkingUpdate,
  downloadingUpdate,
  verifyingUpdate,
  downloadProgress,
  downloadBytesLabel,
  pendingApkCached,
  updateIssueReason,
  onCheckUpdates,
  onInstallUpdate,
}) => (
  <div>
    <button
      type="button"
      disabled={checkingUpdate || downloadingUpdate}
      onClick={onCheckUpdates}
      className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer disabled:opacity-70 text-left"
    >
      <span className="flex items-center gap-3 min-w-0">
        <span
          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
            updateInfo?.hasUpdate
              ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
              : updateInfo && !updateInfo.hasUpdate
                ? 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-400'
                : 'bg-[var(--surface-2)] text-[var(--primary)]'
          }`}
        >
          {checkingUpdate ? (
            <Loader2 className="w-4 h-4" />
          ) : updateInfo && !updateInfo.hasUpdate ? (
            <ShieldCheck className="w-4 h-4" />
          ) : (
            <Smartphone className="w-4 h-4" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
            {lang === 'bn' ? 'অ্যাপ আপডেট ও ভার্সন' : 'App Updates & Version'}
          </span>
          <span className="block text-[11px] text-[var(--text-soft)] truncate tabular-nums">
            {checkingUpdate
              ? lang === 'bn'
                ? 'যাচাই করা হচ্ছে...'
                : 'Checking latest release...'
              : updateInfo?.hasUpdate
                ? lang === 'bn'
                  ? `নতুন আপডেট v${updateInfo.latestVersion} প্রস্তুত`
                  : `Update v${updateInfo.latestVersion} available`
                : `v${currentVersion}${currentVersionCode > 0 ? ` (${currentVersionCode})` : ''}`}
          </span>
        </span>
      </span>

      <span className="inline-flex items-center gap-1.5 shrink-0">
        <span
          className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
            updateInfo?.hasUpdate
              ? 'bg-[var(--primary)]/14 text-[var(--primary)] border border-[var(--primary)]/35'
              : 'bg-[var(--surface-2)] text-[var(--text-soft)]'
          }`}
        >
          {updateInfo?.hasUpdate ? `New · v${updateInfo.latestVersion}` : `v${currentVersion}`}
        </span>
        <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
      </span>
    </button>

    {updateInfo?.hasUpdate && (
      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-xs font-extrabold text-emerald-700 dark:text-emerald-300 truncate">
              {updateInfo.releaseName}
            </span>
            <span className="block text-[10.5px] font-semibold text-[var(--text-soft)] tabular-nums">
              {lang === 'bn'
                ? `ইনস্টলড: v${currentVersion} → নতুন: v${updateInfo.latestVersion}`
                : `Installed: v${currentVersion} → New: v${updateInfo.latestVersion}`}
            </span>
          </div>
          {updateInfo.apkSize && (
            <span className="text-[11px] font-semibold text-[var(--text-soft)] tabular-nums shrink-0">
              {(updateInfo.apkSize / (1024 * 1024)).toFixed(1)} MB
            </span>
          )}
        </div>

        {updateInfo.releaseNotes && (
          <p className="text-[11px] text-[var(--text-soft)] whitespace-pre-line line-clamp-4 m-0">
            {updateInfo.releaseNotes}
          </p>
        )}

        {downloadingUpdate && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-[var(--primary)] tabular-nums">
              <span>
                {verifyingUpdate
                  ? lang === 'bn'
                    ? 'APK যাচাই করা হচ্ছে...'
                    : 'Verifying APK...'
                  : lang === 'bn'
                    ? `অ্যাপের ভেতরেই ডাউনলোড হচ্ছে${downloadBytesLabel ? ` (${downloadBytesLabel})` : '...'}`
                    : `Downloading in app${downloadBytesLabel ? ` (${downloadBytesLabel})` : '...'}`}
              </span>
              <span>{downloadProgress}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-all duration-150"
                style={{ width: `${Math.max(8, downloadProgress)}%` }}
              />
            </div>
          </div>
        )}

        {updateIssueReason && !downloadingUpdate && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 space-y-2">
            <p className="m-0 leading-relaxed">
              {updateIssueReason === 'signature_mismatch'
                ? lang === 'bn'
                  ? 'ফোনের পুরোনো অ্যাপের সিগনেচার ও নতুন APK-এর সিগনেচার আলাদা। অ্যান্ড্রয়েডের নিয়মে আলাদা সিগনেচারে ওভাররাইট করা যায় না—তাই শুধু একবার পুরোনো অ্যাপটি আনইনস্টল করে নতুনটি ইনস্টল করুন (আপনার সব অর্ডার ও ডেটা ক্লাউডে ১০০% নিরাপদ আছে)। এরপর থেকে সব আপডেট সরাসরি অ্যাপ থেকেই ইনস্টল হবে।'
                  : 'Installed build uses a different signing key than the new APK. Uninstall once and install the new build cleanly (all orders & data stay 100% safe in the cloud).'
                : updateIssueReason === 'permission_required'
                  ? lang === 'bn'
                    ? 'APK ডাউনলোড সম্পন্ন হয়েছে! নিচের বাটনে চাপ দিয়ে "Install unknown apps" চালু করুন—ফিরে এলেই আপডেট সরাসরি ইনস্টল হবে।'
                    : 'APK is downloaded! Enable "Install unknown apps" below and return to install automatically.'
                  : updateIssueReason}
            </p>
            {updateIssueReason === 'permission_required' && (
              <button
                type="button"
                onClick={() => openInstallPermissionSettingsNative()}
                className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer tactile"
              >
                {lang === 'bn' ? 'অনুমতি সেটিংস খুলুন' : 'Open Permission Settings'}
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={downloadingUpdate}
          onClick={onInstallUpdate}
          className="w-full py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile disabled:opacity-60"
        >
          {downloadingUpdate ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isNativeApp() ? (
            <Download className="w-4 h-4" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>
            {downloadingUpdate
              ? verifyingUpdate
                ? lang === 'bn'
                  ? 'যাচাই করা হচ্ছে...'
                  : 'Verifying APK...'
                : lang === 'bn'
                  ? `ডাউনলোড হচ্ছে (${downloadProgress}%)...`
                  : `Downloading (${downloadProgress}%)...`
              : pendingApkCached && isNativeApp()
                ? lang === 'bn'
                  ? `এখনই ইনস্টল করুন (v${updateInfo.latestVersion} প্রস্তুত)`
                  : `Install Now (v${updateInfo.latestVersion} ready)`
                : updateIssueReason
                  ? lang === 'bn'
                    ? `আবার চেষ্টা করুন (v${updateInfo.latestVersion})`
                    : `Retry In-App Update (v${updateInfo.latestVersion})`
                  : isNativeApp()
                    ? lang === 'bn'
                      ? `v${updateInfo.latestVersion} ডাউনলোড ও ইনস্টল করুন`
                      : `Download & Install v${updateInfo.latestVersion}`
                    : lang === 'bn'
                      ? 'এখনই আপডেট ও রিলোড করুন'
                      : 'Update & Reload Now'}
          </span>
        </button>
      </div>
    )}
  </div>
);

interface UpdateFallbackModalProps {
  open: boolean;
  onClose: () => void;
  lang: 'bn' | 'en';
  currentVersion: string;
  updateInfo: AppUpdateInfo | null;
  updateIssueReason: string | null;
}

export const UpdateFallbackModal: React.FC<UpdateFallbackModalProps> = ({
  open,
  onClose,
  lang,
  currentVersion,
  updateInfo,
  updateIssueReason,
}) => {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? 'অ্যাপ আপডেট' : 'App Update'}
              </h3>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {lang === 'bn' ? 'বর্তমান ভার্সন:' : 'Current Version:'} v{currentVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer tactile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 leading-relaxed">
          {updateIssueReason === 'signature_mismatch'
            ? lang === 'bn'
              ? 'ফোনে থাকা অ্যাপ ও নতুন APK-এর সিগনেচার এক নয়। নিচের বাটন থেকে নতুন APK ব্রাউজারে ডাউনলোড করুন এবং ফোনের পুরোনো SheVeils অ্যাপটি একবার আনইনস্টল করে নতুনটি ইনস্টল করুন (অর্ডার ডেটা ক্লাউডে নিরাপদ আছে)।'
              : 'The new APK uses a different signing key than your installed version. Download the APK in your browser below, uninstall the old app once, and install the new one (your cloud data stays safe).'
            : updateIssueReason
              ? lang === 'bn'
                ? `ইন-অ্যাপ ইনস্টল সমস্যা (${updateIssueReason})। সরাসরি ব্রাউজার থেকে APK ডাউনলোড করে ইনস্টল করুন:`
                : `In-app install failed (${updateIssueReason}). Download and install directly from the browser:`
              : lang === 'bn'
                ? 'নতুন আপডেট চেক করতে নিচের বাটনে ট্যাপ করুন'
                : 'Tap the button below to check for new updates'}
        </p>

        <div className="space-y-2">
          {typeof window !== 'undefined' &&
          typeof window.AndroidUpdater?.openExternalUrl === 'function' ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                openLatestReleaseInBrowser(updateInfo?.apkUrl || GITHUB_LATEST_RELEASE_PAGE);
                onClose();
              }}
              className="w-full h-11 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile"
            >
              <ExternalLink className="w-4 h-4" />
              <span>
                {updateInfo?.apkUrl
                  ? lang === 'bn'
                    ? 'ব্রাউজারে APK ডাউনলোড করুন'
                    : 'Download APK in Browser'
                  : lang === 'bn'
                    ? 'রিলিজ পেজ খুলুন'
                    : 'Open Release Page'}
              </span>
            </button>
          ) : (
            <a
              href={updateInfo?.apkUrl || GITHUB_LATEST_RELEASE_PAGE}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              className="w-full h-11 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile no-underline"
            >
              <ExternalLink className="w-4 h-4" />
              <span>
                {updateInfo?.apkUrl
                  ? lang === 'bn'
                    ? 'ব্রাউজারে APK ডাউনলোড করুন'
                    : 'Download APK in Browser'
                  : lang === 'bn'
                    ? 'রিলিজ পেজ খুলুন'
                    : 'Open Release Page'}
              </span>
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer tactile"
          >
            {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

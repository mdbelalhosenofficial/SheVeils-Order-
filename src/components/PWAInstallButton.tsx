import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { useI18n } from '@/i18n';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const { lang, t } = useI18n();

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title={t('install_app')}
        className={
          compact
            ? 'h-[34px] px-2.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer hover:bg-[#0052CC]'
            : 'w-full py-3 px-4 rounded-xl bg-[#0866FF] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-[#0052CC]'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{t('install_app')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'h-[34px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer'
              : 'w-full py-3 px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer'
          }
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{t('install_app')}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-[var(--text)]">
                  {lang === 'bn' ? 'iPhone / iPad-এ ইনস্টল করুন' : 'Install on iPhone / iPad'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-soft)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[var(--text-soft)] leading-relaxed">
                {lang === 'bn' ? (
                  <>
                    ১. Safari নিচের <strong>Share</strong> বাটনে ট্যাপ করুন।
                    <br />
                    ২. নিচে স্ক্রল করে <strong>Add to Home Screen</strong> চাপুন।
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari toolbar.
                    <br />
                    2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  </>
                )}
              </p>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

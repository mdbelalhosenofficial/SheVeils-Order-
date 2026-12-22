import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/useTheme';
import { useSettings } from '@/hooks/useAppData';
import { getMediaUrl, isSupabaseConfigured } from '@/lib/supabase';
import { isNativeApp } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { PWAInstallButton } from '@/components/PWAInstallButton';

export const LoginPage: React.FC = () => {
  const { user, staff, loading, authError, signIn } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { data: settings } = useSettings();
  const logoSrc = getMediaUrl(settings?.company?.logo_path) || '/brand-logo.png';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const native = isNativeApp();

  if (!loading && user && staff) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    triggerHaptic('light');
    if (!isSupabaseConfigured) {
      setErrorMsg(
        lang === 'bn'
          ? 'Supabase সংযোগ কনফিগার করা হয়নি। .env ফাইলে VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY যোগ করুন।'
          : 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
      );
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await signIn(email.trim(), password);
    if (res.error) {
      triggerHaptic('warning');
      setErrorMsg(res.error);
    } else {
      triggerHaptic('success');
    }
    setSubmitting(false);
  };

  const displayError = errorMsg || authError;

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-4 overflow-y-auto text-[var(--text)] relative">
      {/* Top-Right Compact Controls */}
      <div
        style={{
          top: native
            ? 'max(env(safe-area-inset-top), 24px)'
            : 'max(env(safe-area-inset-top), 16px)',
        }}
        className="fixed right-4 z-20 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setLang(lang === 'en' ? 'bn' : 'en');
          }}
          title={lang === 'en' ? 'বাংলায় পরিবর্তন করুন' : 'Switch to English'}
          aria-label={lang === 'en' ? 'Switch language to Bangla' : 'Switch language to English'}
          className="h-9 min-w-[44px] px-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-xs font-extrabold text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
        >
          {lang === 'en' ? 'BN' : 'EN'}
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            toggleTheme();
          }}
          aria-label="Toggle Theme"
          className="w-9 h-9 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      {/* Clean Login Card */}
      <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 sm:p-7 shadow-sm">
        <div className="flex flex-col items-center text-center mb-6">
          {getMediaUrl(settings?.company?.logo_path) ? (
            <div className="w-16 h-16 rounded-full overflow-hidden bg-[#144530] border border-[#144530] p-1.5 mb-3 flex items-center justify-center">
              <img
                src={logoSrc}
                alt={settings?.company?.name || 'SheVeils'}
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (!img.src.endsWith('/brand-logo.png')) img.src = '/brand-logo.png';
                }}
                className="w-full h-full object-contain"
              />
            </div>
          ) : null}
          <h1 className="sr-only">{settings?.company?.name || 'SheVeils'}</h1>
          <img
            src="/assets/catalog/sheveils-logo-dark.png"
            alt={settings?.company?.name || 'SheVeils'}
            className="h-20 sm:h-24 w-auto object-contain select-none dark:hidden"
          />
          <img
            src="/assets/catalog/sheveils-logo-light.png"
            alt={settings?.company?.name || 'SheVeils'}
            className="h-20 sm:h-24 w-auto object-contain select-none hidden dark:block"
          />
          <p className="text-xs font-medium text-[var(--text-soft)] mt-2">
            {t('login_subtitle')}
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
            <div className="font-bold mb-1">
              {lang === 'bn' ? 'Supabase কনফিগারেশন বাকি' : 'Supabase Setup Required'}
            </div>
            <div>
              {lang === 'bn'
                ? '.env.local বা Vercel Environment Variables-এ VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY যোগ করুন।'
                : 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env.local or Vercel environment variables.'}
            </div>
          </div>
        )}

        {displayError && (
          <div className="mb-4 p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-[var(--danger)] text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              {t('email')}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-soft)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@sheveils.com"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-2xl glass-input text-sm text-[var(--text)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              {t('password')}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-soft)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-10 py-2.5 rounded-2xl glass-input text-sm text-[var(--text)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-xl flex items-center justify-center text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer tactile disabled:opacity-60 mt-2"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            <span>{submitting ? t('logging_in') : t('login')}</span>
          </button>
        </form>

        <div className="mt-4 empty:hidden">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );
};

export default LoginPage;

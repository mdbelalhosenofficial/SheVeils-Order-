import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LogIn, AlertCircle, Moon, Sun } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/useTheme';
import { isSupabaseConfigured } from '@/lib/supabase';
import { PWAInstallButton } from '@/components/PWAInstallButton';

export const LoginPage: React.FC = () => {
  const { user, staff, loading, authError, signIn } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!loading && user && staff) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setErrorMsg(res.error);
    }
    setSubmitting(false);
  };

  const displayError = errorMsg || authError;

  return (
    <div className="min-h-full flex flex-col items-center justify-center p-4 bg-[var(--bg-color)] text-[var(--text)]">
      <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <div className="flex bg-[var(--surface-2)] border border-[var(--border)] rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                lang === 'bn' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs' : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                lang === 'en' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs' : 'text-[var(--text-soft)]'
              }`}
            >
              EN
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Theme"
              className="w-8 h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--text-soft)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="text-center mb-6">
          <h1 className="text-3xl font-extrabold tracking-tight">
            <span className="text-[var(--primary)]">She</span>Veils
          </h1>
          <p className="text-xs font-medium text-[var(--text-soft)] mt-1">
            {t('login_subtitle')}
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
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
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--danger)] text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              {t('email')}
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@sheveils.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              {t('password')}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-[#0866FF] hover:bg-[#0052CC] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 mt-2"
          >
            <LogIn className="w-4 h-4" />
            <span>{submitting ? t('logging_in') : t('login')}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

export default LoginPage;

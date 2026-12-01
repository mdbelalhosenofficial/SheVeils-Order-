import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LogIn, AlertCircle, Moon, Sun } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/useTheme';
import { isSupabaseConfigured } from '@/lib/supabase';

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
    <div className="min-h-full flex flex-col items-center justify-center p-4 text-[var(--text)]">
      <div className="w-full max-w-sm glass-panel rounded-3xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex glass-sub rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile ${
                lang === 'bn' ? 'bg-[var(--primary)] text-white shadow-xs' : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile ${
                lang === 'en' ? 'bg-[var(--primary)] text-white shadow-xs' : 'text-[var(--text-soft)]'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Theme"
            className="w-9 h-9 rounded-2xl glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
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
              className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm text-[var(--text)]"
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
              className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm text-[var(--text)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer tactile disabled:opacity-60 mt-2 shadow-md"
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

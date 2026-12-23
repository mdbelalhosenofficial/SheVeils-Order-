import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { clearAllLocalCaches } from '@/lib/localCache';
import { clearOrdersMirror } from '@/lib/offlineOrdersStore';
import { idbPersister, queryClient, resetPrefetchMarker } from '@/lib/queryClient';
import type { StaffMember } from '@/types';

interface CachedUserSnapshot {
  id: string;
  email?: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  staff: StaffMember | null;
  isOwner: boolean;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const STAFF_CACHE_KEY = 'sheveils_staff_profile_v1';
const USER_CACHE_KEY = 'sheveils_auth_user_v1';

function readCachedUser(): CachedUserSnapshot | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUserSnapshot;
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}

function readCachedStaff(userId?: string): StaffMember | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(STAFF_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffMember;
    return parsed?.id === userId ? parsed : null;
  } catch {
    return null;
  }
}

function readInitialAuthCache(): {
  user: User | null;
  staff: StaffMember | null;
} {
  if (!isSupabaseConfigured) return { user: null, staff: null };
  const cachedUser = readCachedUser();
  if (!cachedUser) return { user: null, staff: null };
  const cachedStaff = readCachedStaff(cachedUser.id);
  if (!cachedStaff) return { user: null, staff: null };
  return {
    user: { id: cachedUser.id, email: cachedUser.email || '' } as User,
    staff: cachedStaff,
  };
}

function hasStoredSupabaseSession(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        const val = localStorage.getItem(k);
        if (val && val !== 'null' && val !== '{}') return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCache = readInitialAuthCache();

  const [session, setSession] = useState<Session | null>(null);
  const [cachedUser, setCachedUser] = useState<User | null>(initialCache.user);
  const [staff, setStaff] = useState<StaffMember | null>(initialCache.staff);
  const [loading, setLoading] = useState<boolean>(() => {
    if (!isSupabaseConfigured) return false;
    if (initialCache.user && initialCache.staff) return false;
    return hasStoredSupabaseSession();
  });
  const [authError, setAuthError] = useState<string | null>(null);

  const persistAuthCache = useCallback((u: User, s: StaffMember) => {
    try {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify({ id: u.id, email: u.email || '' }));
      localStorage.setItem(STAFF_CACHE_KEY, JSON.stringify(s));
    } catch {
      // ignore
    }
  }, []);

  const clearAuthCache = useCallback(() => {
    setCachedUser(null);
    try {
      localStorage.removeItem(STAFF_CACHE_KEY);
      localStorage.removeItem(USER_CACHE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const inflightProfileRef = useRef<{ userId: string; token: symbol; promise: Promise<void> } | null>(null);

  const loadStaffProfile = useCallback(
    (authUser: User): Promise<void> => {
      const existingInflight = inflightProfileRef.current;
      if (existingInflight && existingInflight.userId === authUser.id) {
        return existingInflight.promise;
      }

      const cached = readCachedStaff(authUser.id);
      if (cached) {
        setStaff((prev) => (prev?.id === cached.id ? prev : cached));
      }

      if (!navigator.onLine) {
        return Promise.resolve();
      }

      const token = Symbol();
      const promise = (async () => {
        try {
          let { data, error } = await supabase
            .from('staff')
            .select('id, name, role, position, position_preset, permissions, duty_schedule, created_at')
            .eq('id', authUser.id)
            .maybeSingle();

          if (
            error &&
            (error.code === '42703' ||
              /position|position_preset|permissions|duty_schedule|42703/i.test(String(error.message || '')))
          ) {
            const retryDuty = await supabase
              .from('staff')
              .select('id, name, role, duty_schedule, created_at')
              .eq('id', authUser.id)
              .maybeSingle();
            data = retryDuty.data as typeof data;
            error = retryDuty.error;

            if (
              error &&
              (error.code === '42703' || /duty_schedule|42703/i.test(String(error.message || '')))
            ) {
              const retryBase = await supabase
                .from('staff')
                .select('id, name, role, created_at')
                .eq('id', authUser.id)
                .maybeSingle();
              data = retryBase.data as typeof data;
              error = retryBase.error;
            }
          }

          if (error) {
            const msg = String(error.message || '');
            const isNet = !navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch|timeout|network/i.test(msg);
            if (!cached && !isNet) {
              setAuthError(msg);
            }
            return;
          }

          if (!data) {
            setAuthError('এই অ্যাকাউন্টটি স্টাফ তালিকায় যুক্ত নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করে আপনার অ্যাকাউন্টটি যুক্ত করুন।');
            setStaff(null);
            clearAuthCache();
            return;
          }

          const staffRow = data as StaffMember;
          setAuthError(null);
          setStaff(staffRow);
          setCachedUser(authUser);
          persistAuthCache(authUser, staffRow);
        } catch (err) {
          if (!cached && navigator.onLine) {
            setAuthError(err instanceof Error ? err.message : 'Network error');
          }
        } finally {
          if (inflightProfileRef.current?.token === token) {
            inflightProfileRef.current = null;
          }
        }
      })();

      inflightProfileRef.current = { userId: authUser.id, token, promise };
      return promise;
    },
    [clearAuthCache, persistAuthCache],
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const safetyTimer = window.setTimeout(() => {
      if (mounted) setLoading(false);
    }, 6000);

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (data.session?.user) {
          setSession(data.session);
          setCachedUser(data.session.user);
          const cached = readCachedStaff(data.session.user.id);
          if (cached) {
            setStaff(cached);
            setLoading(false);
          }
          if (!navigator.onLine) {
            setLoading(false);
            return;
          }
          loadStaffProfile(data.session.user).finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          // Offline or transient refresh error: keep cached user/staff so app works offline seamlessly
          if (!navigator.onLine || error) {
            setLoading(false);
            return;
          }
          setSession(null);
          setStaff(null);
          clearAuthCache();
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (nextSession?.user) {
        setSession(nextSession);
        setCachedUser(nextSession.user);
        void loadStaffProfile(nextSession.user);
      } else if (event === 'SIGNED_OUT' || (navigator.onLine && event === 'INITIAL_SESSION')) {
        setSession(null);
        setStaff(null);
        setAuthError(null);
        clearAuthCache();
      }
    });

    return () => {
      mounted = false;
      window.clearTimeout(safetyTimer);
      sub.subscription.unsubscribe();
    };
  }, [clearAuthCache, loadStaffProfile]);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { error: error.message };
    }
    if (data.session) {
      setSession(data.session);
    }
    if (data.user) {
      setCachedUser(data.user);
      await loadStaffProfile(data.user);
    }
    return { error: null };
  };

  const signOut = async () => {
    inflightProfileRef.current = null;
    await supabase.auth.signOut();
    setStaff(null);
    setSession(null);
    clearAuthCache();
    try {
      clearOrdersMirror();
      clearAllLocalCaches();
      localStorage.removeItem('sheveils_staff_profiles_v2');
      localStorage.removeItem('daily_notes');
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('sheveils_studio_draft') || k === 'sheveils_daily_notes')) {
          localStorage.removeItem(k);
        }
      }
      queryClient.clear();
      void idbPersister.removeClient();
      resetPrefetchMarker();
    } catch {
      // ignore
    }
  };

  const refreshProfile = async () => {
    const activeUser = session?.user ?? cachedUser;
    if (activeUser?.id) {
      await loadStaffProfile(activeUser);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? cachedUser,
        staff,
        isOwner: staff?.role === 'owner',
        loading,
        authError,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

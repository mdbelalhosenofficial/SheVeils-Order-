import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { StaffMember } from '@/types';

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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState<StaffMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadStaffProfile = useCallback(async (uid: string) => {
    const cached = readCachedStaff(uid);
    if (cached) setStaff(cached);

    const { data, error } = await supabase
      .from('staff')
      .select('id, name, role, created_at')
      .eq('id', uid)
      .maybeSingle();

    if (error) {
      setAuthError(error.message);
      return;
    }

    if (!data) {
      setAuthError('এই অ্যাকাউন্টটি staff টেবিলে যোগ করা হয়নি। Owner-কে add_staff.sql চালাতে বলুন।');
      setStaff(null);
      return;
    }

    setAuthError(null);
    setStaff(data as StaffMember);
    try {
      localStorage.setItem(STAFF_CACHE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const safetyTimer = window.setTimeout(() => {
      if (mounted) setLoading(false);
    }, 5000);

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        if (data.session?.user) {
          const cached = readCachedStaff(data.session.user.id);
          if (cached) {
            setStaff(cached);
            setLoading(false);
          }
          loadStaffProfile(data.session.user.id).finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession?.user) {
        loadStaffProfile(nextSession.user.id);
      } else {
        setStaff(null);
        setAuthError(null);
        try {
          localStorage.removeItem(STAFF_CACHE_KEY);
        } catch {
          // ignore
        }
      }
    });

    return () => {
      mounted = false;
      window.clearTimeout(safetyTimer);
      sub.subscription.unsubscribe();
    };
  }, [loadStaffProfile]);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { error: error.message };
    }
    if (data.user) {
      await loadStaffProfile(data.user.id);
    }
    return { error: null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setStaff(null);
    setSession(null);
    try {
      localStorage.removeItem(STAFF_CACHE_KEY);
      const { clearAllLocalCaches } = await import('@/lib/localCache');
      const { resetPrefetchMarker } = await import('./useAppData');
      clearAllLocalCaches();
      resetPrefetchMarker();
    } catch {
      // ignore
    }
  };

  const refreshProfile = async () => {
    if (session?.user?.id) {
      await loadStaffProfile(session.user.id);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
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

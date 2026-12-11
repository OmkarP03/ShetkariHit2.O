import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, supabaseConfigError } from '@/services/supabase';
import type { Tables } from '@/types/database';

export type Profile = Tables<'profiles'>;

interface AuthValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  ready: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(!supabaseConfigError);
  const [ready, setReady] = useState(Boolean(supabaseConfigError));
  const currentUser = useRef<User | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (supabaseConfigError) return;
    // Supabase holds its auth lock while calling this listener. Profile requests
    // run in a separate React effect so they never wait on that same lock.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (currentUser.current?.id !== next?.user.id) {
        requestId.current += 1;
        setProfile(null);
        setLoading(Boolean(next));
      }
      currentUser.current = next?.user ?? null;
      setSession(next);
      setReady(true);
      if (!next) setLoading(false);
    });
    return () => { requestId.current += 1; data.subscription.unsubscribe(); };
  }, []);

  const refreshProfile = useCallback(async () => {
    const user = currentUser.current;
    if (!user) return;
    const request = ++requestId.current;
    const isCurrent = () => request === requestId.current && currentUser.current?.id === user.id;
    try {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (!isCurrent() || error || !data) return;
      setProfile(data);

      const metadata = user.user_metadata;
      const onboarding = metadata.shetkarihit_onboarding;
      const avatar = metadata.avatar_url ?? metadata.picture;
      if (!data.is_profile_complete && onboarding && typeof onboarding === 'object') {
        const { mobile, village, taluka, district, state, preferred_language } = onboarding;
        if (typeof mobile === 'string' && /^\+91[6-9]\d{9}$/.test(mobile)
          && [village, taluka, district, state].every((value) => typeof value === 'string' && value.trim())) {
          const { data: updated } = await supabase.from('profiles').update({
            mobile, village, taluka, district, state, is_profile_complete: true,
            preferred_language: preferred_language === 'en' ? 'en' : 'mr',
          }).eq('id', user.id).or('is_profile_complete.is.null,is_profile_complete.eq.false').select().maybeSingle();
          if (isCurrent() && updated) setProfile(updated);
        }
      } else if (!data.profile_image_url && typeof avatar === 'string' && avatar.startsWith('https://')) {
        const { data: updated } = await supabase.from('profiles').update({ profile_image_url: avatar })
          .eq('id', user.id).is('profile_image_url', null).select().maybeSingle();
        if (isCurrent() && updated) setProfile(updated);
      }
    } catch (error) {
      console.error('[auth] profile load failed', error);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  const userId = session?.user.id;
  useEffect(() => { if (userId) void refreshProfile(); }, [userId, refreshProfile]);

  const value = useMemo<AuthValue>(() => ({
    user: session?.user ?? null,
    session,
    profile,
    loading,
    ready,
    refreshProfile,
    signOut: async () => {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    },
  }), [session, profile, loading, ready, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

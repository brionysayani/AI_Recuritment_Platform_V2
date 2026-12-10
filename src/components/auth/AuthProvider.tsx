import React, { useEffect } from 'react';
import { useStore } from '../../store/useStore';
import { clearSupabaseAuthSession, isDemoMode, supabase } from '../../lib/supabase';

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setUser, setAuthLoading } = useStore();

  useEffect(() => {
    let isMounted = true;

    if (isDemoMode) {
      setUser({
        id: 'demo-user',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'demo@airecruit.local',
        email_confirmed_at: new Date().toISOString(),
        phone: '',
        confirmed_at: new Date().toISOString(),
        last_sign_in_at: new Date().toISOString(),
        app_metadata: { provider: 'demo', providers: ['demo'] },
        user_metadata: { full_name: 'Demo Recruiter', name: 'Demo Recruiter' },
        identities: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      } as any);
      return () => { isMounted = false; };
    }

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!isMounted) return;

        if (error) {
          clearSupabaseAuthSession();
          setUser(null);
          setAuthLoading(false);
          return;
        }

        setUser(data.session?.user ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        clearSupabaseAuthSession();
        if (!isMounted) return;
        setUser(null);
        setAuthLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    const loadingFallback = window.setTimeout(() => {
      if (isMounted) setAuthLoading(false);
    }, 16000);

    return () => {
      isMounted = false;
      window.clearTimeout(loadingFallback);
      subscription.unsubscribe();
    };
  }, [setUser, setAuthLoading]);

  return <>{children}</>;
}

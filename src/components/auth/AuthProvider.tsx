import React, { useEffect } from 'react';
import { useStore } from '../../store/useStore';
import { clearSupabaseAuthSession, supabase } from '../../lib/supabase';

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setUser, setAuthLoading } = useStore();

  useEffect(() => {
    let isMounted = true;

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

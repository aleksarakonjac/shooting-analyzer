import { cache } from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import type { SessionProfile } from './guard';

export type { SessionProfile } from './guard';

/**
 * The signed-in user, checked with the auth server once per request: the layout and the page both ask, and each
 * check is a round trip, so React's request cache shares the answer.
 */
export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  return auth.user ?? null;
});

/** Profile of the signed-in user, or null when signed out or no profile row exists. Once per request. */
export const getSessionProfile = cache(async (): Promise<SessionProfile | null> => {
  const user = await getAuthUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from('profiles').select('id, role, status, tz').eq('id', user.id).maybeSingle();
  return (data as SessionProfile | null) ?? null;
});

import type { createAdminClient } from '@/lib/supabase/admin';

type Db = NonNullable<ReturnType<typeof createAdminClient>>;

/**
 * The account request behind an approval link. A database failure is logged and told apart from a missing
 * account, so that a server problem never reads as a bad link.
 */
export async function readApprovalRequest(db: Db, id: string) {
  const { data, error } = await db.from('profiles').select('display_name, status, role, requested_role').eq('id', id).maybeSingle();
  if (error) {
    console.error('approval request read failed', error.code, error.message);
    return { failed: true as const };
  }
  return { failed: false as const, profile: data };
}

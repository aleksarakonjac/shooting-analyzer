import { Suspense } from 'react';
import { sr } from '@/lib/i18n/sr';
import { verifyApproval } from '@/lib/auth/approvalToken';
import { decideByLink } from '@/lib/auth/actions';
import { readApprovalRequest } from '@/lib/auth/approvalRequest';
import { createAdminClient } from '@/lib/supabase/admin';
import { Wordmark } from '@/components/Wordmark';

type Search = Promise<{ id?: string; sig?: string; greska?: string }>;

export default function ApprovalLinkPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="auth">
      <div className="auth__brand"><Wordmark /></div>
      <section className="auth__card" aria-labelledby="link-title">
        <h1 id="link-title" className="auth__title">{sr.admin.linkTitle}</h1>
        <Suspense fallback={null}>
          <Body searchParams={searchParams} />
        </Suspense>
      </section>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  const { id = '', sig = '', greska } = await searchParams;
  const admin = createAdminClient();
  if (!admin || !verifyApproval(id, sig, process.env.SUPABASE_SERVICE_ROLE_KEY)) return <p role="alert">{sr.admin.linkInvalid}</p>;
  const request = await readApprovalRequest(admin, id);
  if (request.failed) return <p role="alert">{sr.admin.linkError}</p>;
  const p = request.profile;
  if (!p) return <p role="alert">{sr.admin.linkInvalid}</p>;
  if (p.status === 'active') return <p>{sr.admin.linkApproved} ({p.role === 'coach' ? sr.auth.roleCoach : sr.auth.roleShooter})</p>;
  if (p.status === 'disabled') return <p>{sr.admin.linkRejected}</p>;
  const { data: u } = await admin.auth.admin.getUserById(id);
  return (
    <form action={decideByLink} className="stack">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="sig" value={sig} />
      <p>
        <strong>{p.display_name}</strong>
        <br />
        {u.user?.email}
        <br />
        {p.requested_role === 'coach' ? sr.admin.requestedCoach : sr.admin.requestedShooter}
      </p>
      {greska && <p role="alert">{sr.admin.linkNotSaved}</p>}
      <button type="submit" name="decision" value="approve">{sr.admin.approve}</button>
      <button type="submit" name="decision" value="reject" className="button--danger">{sr.admin.reject}</button>
    </form>
  );
}

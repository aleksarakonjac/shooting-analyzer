import { Suspense } from 'react';
import { NewPasswordForm } from '@/components/NewPasswordForm';
import { Wordmark } from '@/components/Wordmark';
import { sr } from '@/lib/i18n/sr';

type Search = Promise<{ token_hash?: string | string[] }>;

// Opening the page spends nothing, so a mail scanner that follows the link leaves it usable.
export default function NewPasswordPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="auth">
      <div className="auth__brand"><Wordmark /></div>
      <section className="auth__card" aria-labelledby="new-password-title">
        <h1 id="new-password-title" className="auth__title">{sr.auth.newPasswordTitle}</h1>
        <Suspense fallback={null}>
          <Body searchParams={searchParams} />
        </Suspense>
      </section>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  const { token_hash: token } = await searchParams;
  return <NewPasswordForm tokenHash={typeof token === 'string' ? token : ''} />;
}

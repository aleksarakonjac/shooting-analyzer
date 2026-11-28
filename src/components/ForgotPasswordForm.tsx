'use client';
import { useActionState } from 'react';
import Link from 'next/link';
import { sr } from '@/lib/i18n/sr';
import { requestPasswordReset } from '@/lib/auth/actions';

export function ForgotPasswordForm() {
  const [state, run, pending] = useActionState(requestPasswordReset, undefined);
  const t = sr.auth;
  return (
    <>
      {state?.sent ? (
        <p role="status">{t.forgotSent}</p>
      ) : (
        <form action={run} className="stack">
          <p>{t.forgotLead}</p>
          <label>
            {t.email}
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <button type="submit" disabled={pending}>{t.forgotSubmit}</button>
        </form>
      )}
      <p className="auth__switch">
        <Link href="/login">{t.backToLogin}</Link>
      </p>
    </>
  );
}

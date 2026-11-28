'use client';
import { useActionState } from 'react';
import Link from 'next/link';
import { sr } from '@/lib/i18n/sr';
import { setNewPassword } from '@/lib/auth/actions';

/** An empty token, or a link that turns out to be spent, leaves only the way to ask for a new one. */
export function NewPasswordForm({ tokenHash }: { tokenHash: string }) {
  const [state, run, pending] = useActionState(setNewPassword, undefined);
  const t = sr.auth;
  const error = tokenHash ? state?.error : 'linkExpired';
  if (error === 'linkExpired' || error === 'passwordRejected') {
    return (
      <>
        <p role="alert">{t[error]}</p>
        <p className="auth__switch">
          <Link href="/zaboravljena-lozinka">{t.requestNewLink}</Link>
        </p>
      </>
    );
  }
  return (
    <form action={run} className="stack">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <label>
        {t.newPassword}
        <input name="password" type="password" minLength={8} autoComplete="new-password" required />
        <small>{t.passwordHint}</small>
      </label>
      <label>
        {t.confirmPassword}
        <input name="confirm" type="password" minLength={8} autoComplete="new-password" required />
      </label>
      {error && <p role="alert">{t[error]}</p>}
      <button type="submit" disabled={pending}>{t.savePassword}</button>
    </form>
  );
}

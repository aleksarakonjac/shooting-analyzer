'use client';
import { useActionState, useEffect, useState } from 'react';
import Link from 'next/link';
import { sr } from '@/lib/i18n/sr';
import { setNewPassword } from '@/lib/auth/actions';

/** Without a token, or with a link that turns out to be spent, there is only the way to a usable link. */
export function NewPasswordForm({ tokenHash }: { tokenHash: string }) {
  const [state, run, pending] = useActionState(setNewPassword, undefined);
  const t = sr.auth;
  // The form holds the token, so the address can drop it: a re-render from the clean address brings none.
  const [token, setToken] = useState(tokenHash);
  if (tokenHash && tokenHash !== token) setToken(tokenHash);
  useEffect(() => {
    // Not left on screen for the next person at a shared computer.
    if (window.location.search.includes('token_hash=')) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);
  const error = token ? state?.error : 'linkMissing';
  if (error === 'linkMissing' || error === 'linkExpired' || error === 'passwordRejected') {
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
      <input type="hidden" name="token_hash" value={token} />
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

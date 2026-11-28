import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestPasswordReset, setNewPassword } from '@/lib/auth/actions';

const auth = {
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
};
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.set(k, v));
  return f;
};
const entry = (over: Record<string, string> = {}) =>
  form({ token_hash: 'hash', password: 'lozinka1', confirm: 'lozinka1', ...over });

beforeEach(() => {
  Object.values(auth).forEach((f) => f.mockReset().mockResolvedValue({ error: null }));
});
afterEach(() => vi.restoreAllMocks());

describe('requestPasswordReset', () => {
  it('asks Supabase to mail the trimmed address', async () => {
    expect(await requestPasswordReset(undefined, form({ email: '  a@b.rs ' }))).toEqual({ sent: true });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.rs');
  });

  it('answers the same when Supabase refuses, and logs it without the address', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({
      error: { status: 429, code: 'over_email_send_rate_limit', message: 'limit for a@b.rs' },
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await requestPasswordReset(undefined, form({ email: 'a@b.rs' }))).toEqual({ sent: true });
    expect(log).toHaveBeenCalledWith('password reset mail failed', 429, 'over_email_send_rate_limit');
    expect(JSON.stringify(log.mock.calls)).not.toContain('a@b.rs');
  });
});

describe('setNewPassword', () => {
  it('refuses a short password without spending the link', async () => {
    expect(await setNewPassword(undefined, entry({ password: '1234567', confirm: '1234567' }))).toEqual({ error: 'passwordShort' });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('refuses passwords that differ without spending the link', async () => {
    expect(await setNewPassword(undefined, entry({ confirm: 'lozinka2' }))).toEqual({ error: 'passwordMismatch' });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('changes nothing without a link token, signed in or not', async () => {
    expect(await setNewPassword(undefined, entry({ token_hash: '' }))).toEqual({ error: 'linkExpired' });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('changes nothing with a used or expired link', async () => {
    auth.verifyOtp.mockResolvedValue({ error: { status: 403, code: 'otp_expired' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await setNewPassword(undefined, entry())).toEqual({ error: 'linkExpired' });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('saves the password as typed, signs out other devices and goes home', async () => {
    const typed = ' with spaces around ';
    await expect(setNewPassword(undefined, entry({ password: typed, confirm: typed }))).rejects.toThrow(
      'REDIRECT:/sesije',
    );
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: 'recovery', token_hash: 'hash' });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: typed });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('logs a failed sign-out of other devices and still finishes', async () => {
    auth.signOut.mockResolvedValue({ error: { status: 500, code: 'unexpected_failure' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(setNewPassword(undefined, entry())).rejects.toThrow('REDIRECT:/sesije');
    expect(log).toHaveBeenCalledWith('sign-out of other devices failed', 500, 'unexpected_failure');
  });

  it('counts the old password typed again as done', async () => {
    auth.updateUser.mockResolvedValue({ error: { status: 422, code: 'same_password' } });
    await expect(setNewPassword(undefined, entry())).rejects.toThrow('REDIRECT:/sesije');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('signs out and asks for a new link when Supabase rejects the password', async () => {
    auth.updateUser.mockResolvedValue({ error: { status: 422, code: 'weak_password' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await setNewPassword(undefined, entry())).toEqual({ error: 'passwordRejected' });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(log).toHaveBeenCalledWith('password update failed', 422, 'weak_password');
  });
});

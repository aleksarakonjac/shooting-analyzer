// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { sr } from '../../src/lib/i18n/sr';

vi.mock('@/lib/auth/actions', () => ({ setNewPassword: vi.fn() }));
const { NewPasswordForm } = await import('../../src/components/NewPasswordForm');

const field = () => document.querySelector<HTMLInputElement>('input[name="token_hash"]');

beforeEach(() => window.history.replaceState(null, '', '/nova-lozinka?token_hash=abc'));
afterEach(cleanup);

describe('NewPasswordForm', () => {
  it('takes the token out of the address and keeps it in the form', () => {
    render(<NewPasswordForm tokenHash="abc" />);
    expect(window.location.pathname).toBe('/nova-lozinka');
    expect(window.location.search).toBe('');
    expect(field()?.value).toBe('abc');
  });

  it('keeps the token when the page re-renders from the cleaned address', () => {
    const { rerender } = render(<NewPasswordForm tokenHash="abc" />);
    rerender(<NewPasswordForm tokenHash="" />);
    expect(field()?.value).toBe('abc');
  });

  it('takes a newer link over the one it holds', () => {
    const { rerender } = render(<NewPasswordForm tokenHash="abc" />);
    rerender(<NewPasswordForm tokenHash="def" />);
    expect(field()?.value).toBe('def');
  });

  it('without a token says to open the mailed link again, since a reload does not spend it', () => {
    window.history.replaceState(null, '', '/nova-lozinka');
    render(<NewPasswordForm tokenHash="" />);
    expect(field()).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(sr.auth.linkMissing);
    expect(screen.getByRole('link', { name: sr.auth.requestNewLink })).toBeTruthy();
  });
});

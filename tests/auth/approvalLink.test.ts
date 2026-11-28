import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideByLink } from '@/lib/auth/actions';
import { readApprovalRequest } from '@/lib/auth/approvalRequest';
import { signApproval } from '@/lib/auth/approvalToken';
import { createAdminClient } from '@/lib/supabase/admin';

type Answer = { data?: unknown; error: { code: string; message: string } | null };
const answers: { read: Answer; write: Answer } = { read: { error: null }, write: { error: null } };
const update = vi.fn();
/** A query that takes any number of filters and then answers. */
const query = (answer: () => Answer) => {
  const q = {
    eq: () => q,
    maybeSingle: async () => answer(),
    then: (done: (a: Answer) => unknown) => Promise.resolve(answer()).then(done),
  };
  return q;
};
const db = {
  from: () => ({
    select: () => query(() => answers.read),
    update: (values: unknown) => {
      update(values);
      return query(() => answers.write);
    },
  }),
};
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => db, siteUrl: () => null }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const ID = '00000000-0000-0000-0000-000000000001';
const KEY = 'test-signing-key';
const denied = { code: '42501', message: 'permission denied for table profiles' };
const decision = (value: 'approve' | 'reject') => {
  const f = new FormData();
  f.set('id', ID);
  f.set('sig', signApproval(ID, KEY));
  f.set('decision', value);
  return f;
};
const back = () => `/odobrenje?id=${ID}&sig=${signApproval(ID, KEY)}`;
const client = () => createAdminClient()!;

beforeEach(() => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', KEY);
  answers.read = { data: { requested_role: 'coach' }, error: null };
  answers.write = { error: null };
  update.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('readApprovalRequest', () => {
  it('returns the request', async () => {
    answers.read = { data: { status: 'pending' }, error: null };
    expect(await readApprovalRequest(client(), ID)).toEqual({ failed: false, profile: { status: 'pending' } });
  });

  it('tells a database failure apart from a missing account, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.read = { data: null, error: denied };
    expect(await readApprovalRequest(client(), ID)).toEqual({ failed: true });
    expect(log).toHaveBeenCalledWith('approval request read failed', denied.code, denied.message);
    answers.read = { data: null, error: null };
    expect(await readApprovalRequest(client(), ID)).toEqual({ failed: false, profile: null });
  });
});

describe('decideByLink', () => {
  it('approves with the requested role and returns to the page', async () => {
    await expect(decideByLink(decision('approve'))).rejects.toThrow(`REDIRECT:${back()}`);
    expect(update).toHaveBeenCalledWith({ role: 'coach', status: 'active' });
    await expect(decideByLink(decision('approve'))).rejects.not.toThrow('greska');
  });

  it.each(['read', 'write'] as const)('says the decision was not saved when the %s fails, and logs it', async (step) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers[step] = { data: null, error: denied };
    await expect(decideByLink(decision('reject'))).rejects.toThrow(`REDIRECT:${back()}&greska=1`);
    expect(log).toHaveBeenCalledWith('approval decision failed', denied.code, denied.message);
  });
});

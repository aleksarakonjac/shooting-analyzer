import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { decideRoute, type SessionProfile } from '@/lib/auth/guard';

// Optimistic redirects only; row-level security is the real gate.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims verifies the session token here, without a round trip to the auth server, when the project signs
  // tokens with asymmetric keys (Supabase: JWT signing keys); with the legacy shared secret it asks the server as
  // getUser did. It also refreshes an expired session, as before. This runs before every page and prefetch.
  const { data: claims } = await supabase.auth.getClaims();
  const userId = typeof claims?.claims?.sub === 'string' ? claims.claims.sub : null;
  let profile: SessionProfile | null = null;
  if (userId) {
    const { data } = await supabase.from('profiles').select('id, role, status, tz, onboarded_at').eq('id', userId).maybeSingle();
    profile = data
      ? { id: data.id, role: data.role, status: data.status, tz: data.tz, onboarded: data.onboarded_at !== null }
      : null;
  }

  const decision = decideRoute(request.nextUrl.pathname, profile, userId !== null);
  if ('redirect' in decision) {
    const redirect = NextResponse.redirect(new URL(decision.redirect, request.url));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}

export const config = {
  // /api/inbox is left out: it authorizes by token, and skipping the proxy avoids buffering the upload twice.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/inbox|.*\\.(?:svg|png|jpg|ico|webmanifest|wasm|mjs)$).*)'],
};

import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabasePublicConfig } from './lib/supabase/public-config';

const protectedPaths = [
  '/crm',
  '/dashboard',
  '/tasks',
  '/inbox',
  '/contacts',
  '/projects',
  '/calendar',
  '/outreach',
  '/recordings',
  '/products',
  '/files',
  '/pipelines',
  '/broadcasts',
  '/automations',
  '/flows',
  '/agents',
  '/notifications',
  '/reports',
  '/settings',
];

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const supabaseConfig = getSupabasePublicConfig();

  if (!supabaseConfig) {
    // The public artist website lives at the root (`/`, `/music`, `/contact`,
    // `/shop`) and must not require Supabase or a session. Everything else
    // below is the private management system.
    const needsSupabase =
      pathname.startsWith('/auth/') ||
      pathname.startsWith('/join/') ||
      pathname.startsWith('/collaborate/') ||
      ['/login', '/signup', '/forgot-password', '/reset-password'].includes(
        pathname
      ) ||
      protectedPaths.some((path) => pathname.startsWith(path));

    if (needsSupabase) {
      return new NextResponse('Supabase authentication is not configured.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseConfig.url, supabaseConfig.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Resolve the caller's role for page-level access control.
  let accountRole: string | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('account_role')
      .eq('user_id', user.id)
      .maybeSingle();
    accountRole = profile?.account_role ?? null;
  }

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie);
    });
    return response;
  };

  // Auth pages - redirect to dashboard if already logged in, unless
  // the user is returning to accept an account or project invitation.
  if (
    user &&
    (request.nextUrl.pathname === '/login' ||
      request.nextUrl.pathname === '/signup' ||
      request.nextUrl.pathname === '/forgot-password')
  ) {
    const url = request.nextUrl.clone();
    const inviteToken = request.nextUrl.searchParams.get('invite');
    const collaborationToken = request.nextUrl.searchParams.get('collaborate');
    if (
      collaborationToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/collaborate/${encodeURIComponent(collaborationToken)}`;
      url.search = '';
    } else if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`;
      url.search = '';
    } else {
      url.pathname = '/dashboard';
      url.search = '';
    }
    return withRefreshedCookies(NextResponse.redirect(url));
  }

  // Invite-only signup: block direct access to /signup without an invite
  // or collaborate token. Existing users can still sign in via /login.
  if (
    !user &&
    pathname === '/signup' &&
    !request.nextUrl.searchParams.get('invite') &&
    !request.nextUrl.searchParams.get('collaborate')
  ) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('message', 'signup-requires-invite');
    return withRefreshedCookies(NextResponse.redirect(url));
  }

  // Protected pages - redirect to login if not authenticated
  // Every top-level route under src/app/(dashboard)/ belongs here —
  // middleware.test.ts reads that directory and fails on a missing one.
  // The public website (`/`, `/music`, `/contact`, `/shop`) is excluded.
  if (
    !user &&
    protectedPaths.some((path) => pathname.startsWith(path))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return withRefreshedCookies(NextResponse.redirect(url));
  }

  // Role-based page restrictions.
  // Owner and admin (tech) access every page. Manager / agent / viewer
  // are blocked from automations, flows, AI agents, and workspaces.
  if (user && accountRole) {
    const restrictedPaths = ['/automations', '/flows', '/agents'];
    const isRestricted = restrictedPaths.some((p) =>
      pathname.startsWith(p)
    );
    if (isRestricted) {
      // Only owner and admin can access these pages.
      const allowed = accountRole === 'owner' || accountRole === 'admin';
      if (!allowed) {
        const url = request.nextUrl.clone();
        url.pathname = '/dashboard';
        url.searchParams.set('denied', '1');
        return withRefreshedCookies(NextResponse.redirect(url));
      }
    }
  }

  // API routes that need auth (not provider webhooks / signed status callbacks).
  // The status callback verifies X-Twilio-Signature itself, so it must be
  // reachable without a browser session.
  if (
    !user &&
    request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
    !request.nextUrl.pathname.includes('/webhook') &&
    !request.nextUrl.pathname.startsWith('/api/whatsapp/twilio/status')
  ) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    );
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

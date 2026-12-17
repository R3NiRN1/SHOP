import { NextRequest, NextResponse } from 'next/server';

// Chromium applies form-action to the redirect from NextAuth's sign-in POST.
// Only the built-in sign-in document may continue to the configured issuer.
const formAction = (path: string) => {
  const local = "form-action 'self'";
  if (path !== '/api/auth/signin' || process.env.SHOP_AUTH !== 'oidc') return local;
  try {
    const issuer = new URL(process.env.SHOP_ISSUER ?? '');
    if (issuer.protocol !== 'https:' || issuer.username || issuer.password ||
        issuer.search || issuer.hash || issuer.hostname.includes('*')) return local;
    return local + ' ' + issuer.origin;
  } catch {
    return local;
  }
};

const buildContentSecurityPolicy = (nonce: string, path: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
    // NextAuth v4 renders its built-in credentials page with an inline stylesheet.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    formAction(path),
    "frame-ancestors 'none'",
  ].join('; ');

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const contentSecurityPolicy = buildContentSecurityPolicy(nonce, request.nextUrl.pathname);
  const requestHeaders = new Headers(request.headers);

  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};

import { NextResponse, type NextRequest } from 'next/server'

export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64')
  const dev = process.env.NODE_ENV !== 'production'
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`, // atributos style (largura das barras); scripts continuam travados
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    `worker-src 'self'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ')
  const cab = new Headers(req.headers)
  cab.set('x-nonce', nonce)
  cab.set('Content-Security-Policy', csp)
  const res = NextResponse.next({ request: { headers: cab } })
  res.headers.set('Content-Security-Policy', csp)
  return res
}

export const config = { matcher: ['/((?!api|_next/static|_next/image|favicon\\.ico$|icon\\.svg$|apple-icon|icones/|manifest\\.webmanifest$|sw\\.js$|offline\\.(?:html|js|css)$).*)'] }

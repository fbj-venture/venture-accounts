import { createMiddleware } from "@tanstack/react-start"

// XSS / clickjacking hardening for everything the app serves (registered
// globally in src/start.ts as request middleware).
//
// The CSP allows inline scripts and styles because the framework's hydration
// payload and the theme-init script in __root.tsx are inline; everything else is
// locked to our own origin, so an injected <script src=...>, remote form
// target, <object>, <base> or framing page is refused by the browser.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ")

const HEADERS: Record<string, string> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
}

export const securityHeadersMiddleware = createMiddleware({ type: "request" }).server(
  async ({ next }) => {
    const result = await next()
    for (const [name, value] of Object.entries(HEADERS)) result.response.headers.set(name, value)
    return result
  },
)

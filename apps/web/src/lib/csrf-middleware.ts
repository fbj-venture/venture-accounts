import { createCsrfMiddleware } from "@tanstack/react-start"

// CSRF protection for everything the app serves (registered globally in
// src/start.ts as request middleware, so it covers server functions and the
// /api routes alike). This is TanStack Start's own createCsrfMiddleware, so its
// dev-time "server functions are not protected by the CSRF middleware" check
// recognises it. The session is a cookie, which the browser attaches to
// cross-site requests too, so a state-changing request is only accepted when it
// provably comes from one of our own origins:
//
//  - Sec-Fetch-Site (sent by every modern browser) must be same-origin, or none
//    (user-initiated).
//  - Without it, Origin (then Referer) must be a trusted origin (see
//    trusted-origins.ts; the request's own URL can't be used behind a proxy).
//  - With none of these headers the request is refused (non-browser clients have
//    no ambient cookies to abuse anyway).
//
// GET / HEAD / OPTIONS are never checked: they must not change anything.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

export const csrfMiddleware = createCsrfMiddleware({
  filter: ({ request }) => !SAFE_METHODS.has(request.method.toUpperCase()),
  secFetchSite: ["same-origin", "none"],
  origin: async (origin) => {
    // Imported here so the browser bundle never reaches ENV (varlock) code.
    const { trustedOrigins } = await import("./trusted-origins.ts")
    return trustedOrigins().includes(origin)
  },
})

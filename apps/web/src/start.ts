import { createStart } from "@tanstack/react-start"
import { csrfMiddleware } from "./lib/csrf-middleware.ts"
import { requireSignInMiddleware } from "./lib/require-sign-in-middleware.ts"
import { securityHeadersMiddleware } from "./lib/security-headers-middleware.ts"

// Every request gets security headers (CSP etc., against XSS and clickjacking)
// and goes through csrfMiddleware (state-changing ones must come from our own
// origin); every server function then goes through requireSignInMiddleware (see
// there for the short list of public ones).
export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeadersMiddleware, csrfMiddleware],
  functionMiddleware: [requireSignInMiddleware],
}))

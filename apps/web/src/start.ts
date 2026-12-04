import { createStart } from "@tanstack/react-start"
import { requireSignInMiddleware } from "./lib/require-sign-in-middleware.ts"

// Every server function goes through requireSignInMiddleware first (see there
// for the short list of public ones).
export const startInstance = createStart(() => ({
  functionMiddleware: [requireSignInMiddleware],
}))

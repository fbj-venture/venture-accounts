import { createMiddleware } from "@tanstack/react-start"

// The one gate in front of EVERY server function (registered globally in
// src/start.ts). A server function is a plain HTTP endpoint anyone can call, and
// the /books route guard only controls navigation, so before this a handler that
// forgot requireUser() was readable by the whole internet.
//
// It fails closed: a server function needs a fully signed-in session (password
// AND second factor) unless it is listed below. A new server function is
// therefore protected by default; to make one public you must add it here on
// purpose. Handlers still call requireUser()/requireAdmin() themselves, to get
// the user (audit columns) and to enforce the admin role - this is the
// safety net, not a replacement.

// The server functions that run before anyone is signed in, or that decide for
// themselves (they report "not signed in" rather than failing). Keyed by the
// source file (relative to the app root) and the exported name.
export const PUBLIC_SERVER_FNS: ReadonlyArray<{ filename: string; name: string }> = [
  // The sign-in page's company name and logo.
  { filename: "src/routes/-server/app-company.server.ts", name: "getAppCompany" },
  // Whether to show the "Sign in with Google" button.
  { filename: "src/routes/-server/sign-in-options.server.ts", name: "getGoogleSignInAvailable" },
  // The signed-in user, or null: the /books guard asks it before redirecting.
  { filename: "src/routes/books/-server/session.server.ts", name: "getAuthSession" },
  // Where a half-signed-in user (password done, passkey owed) is up to.
  {
    filename: "src/routes/second-factor/-server/second-factor.server.ts",
    name: "getSecondFactorState",
  },
]

export function isPublicServerFn({ filename, name }: { filename: string; name: string }) {
  const file = filename.replaceAll("\\", "/").replace(/^\.\//, "")
  return PUBLIC_SERVER_FNS.some((entry) => file.endsWith(entry.filename) && entry.name === name)
}

export const requireSignInMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    if (!isPublicServerFn(serverFnMeta)) {
      // Imported here, not at the top, so the browser bundle never reaches the
      // server-only modules (this file is imported by src/start.ts on both sides).
      const { getRequest } = await import("@tanstack/react-start/server")
      const { getVerifiedSession } = await import("./auth-session.server.ts")
      if (!(await getVerifiedSession(getRequest().headers))) {
        throw new Error("Unauthorized: sign in first.")
      }
    }
    return next()
  },
)

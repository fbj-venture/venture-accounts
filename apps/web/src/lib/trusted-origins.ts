import { ENV } from "varlock/env"

// Every origin the app is served from: BETTER_AUTH_URL plus the optional
// comma-separated BETTER_AUTH_TRUSTED_ORIGINS. Used by better-auth, the passkey
// plugin and the CSRF middleware, so they always agree.
export function trustedOrigins(): string[] {
  return [
    ENV.BETTER_AUTH_URL,
    ...(ENV.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]
}

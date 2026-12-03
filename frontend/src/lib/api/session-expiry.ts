import type { QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { isApiError } from "./errors"
import { qk } from "./keys"
import type { AuthState } from "./schemas"

/** A wrong password is also a 401, but it is the login form's own answer, not a session that ended. */
const NOT_A_SESSION_ENDING = new Set(["invalid_credentials"])

const endsSession = (error: unknown): boolean => isApiError(error) && error.status === 401 && !NOT_A_SESSION_ENDING.has(error.code)

/**
 * One place for "the server says we are not signed in": when the app thinks the owner is signed in and any request is
 * refused with 401 (the cookie expired, the password changed, the session was revoked), the cached sign-in state becomes a
 * visitor's. `useRefetchWhenViewerChanges` then reloads what the visitor may see, and the owner is told once.
 * A visitor was never signed in, so a 401 for them (a file route) changes nothing.
 */
export function endSessionOn401(client: QueryClient, error: unknown): void {
  const auth = client.getQueryData<AuthState>(qk.auth)
  if (!auth?.authenticated || !endsSession(error)) return
  client.setQueryData<AuthState>(qk.auth, { authenticated: false, setup_required: auth.setup_required })
  toast.message("You were signed out. Sign in again to keep editing.")
}

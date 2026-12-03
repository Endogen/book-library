import { MutationObserver, type QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { makeQueryClient } from "@/components/providers/query-provider"
import { ApiError } from "./errors"
import { qk } from "./keys"
import type { AuthState } from "./schemas"

vi.mock("sonner", () => ({ toast: { message: vi.fn(), error: vi.fn(), success: vi.fn() } }))

const OWNER: AuthState = { authenticated: true, setup_required: false }
const unauthorized = () => new ApiError(401, "unauthorized", "Sign in to make changes.")

const failingQuery = (client: QueryClient, error: unknown) => client.fetchQuery({ queryKey: ["probe", Math.random()], queryFn: () => Promise.reject(error), retry: false }).catch(() => {})
const failingMutation = (client: QueryClient, error: unknown) => new MutationObserver(client, { mutationFn: () => Promise.reject(error) }).mutate().catch(() => {})
const authOf = (client: QueryClient) => client.getQueryData<AuthState>(qk.auth)

describe("a 401 while signed in ends the session in the app", () => {
  let client: QueryClient
  beforeEach(() => {
    client = makeQueryClient()
    client.setQueryData(qk.auth, OWNER)
  })
  afterEach(() => vi.clearAllMocks())

  it("turns the cached sign-in state into a visitor's and says so, when a query is refused", async () => {
    await failingQuery(client, unauthorized())
    expect(authOf(client)).toEqual({ authenticated: false, setup_required: false })
    expect(toast.message).toHaveBeenCalledTimes(1)
    expect(vi.mocked(toast.message).mock.calls[0][0]).toMatch(/signed out/i)
  })

  it("does the same when a change (mutation) is refused", async () => {
    await failingMutation(client, unauthorized())
    expect(authOf(client)?.authenticated).toBe(false)
  })

  it("says it once however many requests fail together", async () => {
    await Promise.all([failingQuery(client, unauthorized()), failingQuery(client, unauthorized()), failingMutation(client, unauthorized())])
    expect(toast.message).toHaveBeenCalledTimes(1)
  })

  it("keeps the first-run flag it was told", async () => {
    client.setQueryData(qk.auth, { authenticated: true, setup_required: true })
    await failingQuery(client, unauthorized())
    expect(authOf(client)).toEqual({ authenticated: false, setup_required: true })
  })

  it("ignores a wrong password at the login form: that is not a session ending", async () => {
    await failingMutation(client, new ApiError(401, "invalid_credentials", "That password is not right."))
    expect(authOf(client)).toEqual(OWNER)
    expect(toast.message).not.toHaveBeenCalled()
  })

  it("ignores every other failure", async () => {
    for (const error of [new ApiError(403, "owner_only", "no"), new ApiError(500, "internal", "boom"), new ApiError(404, "book_not_found", "none"), new Error("offline")]) await failingQuery(client, error)
    expect(authOf(client)).toEqual(OWNER)
    expect(toast.message).not.toHaveBeenCalled()
  })

  it("says nothing to a visitor, who was never signed in (a visitor's 401 on a file is normal)", async () => {
    client.setQueryData(qk.auth, { authenticated: false, setup_required: false })
    await failingQuery(client, unauthorized())
    expect(toast.message).not.toHaveBeenCalled()
  })

  it("can say it again after the owner signs back in and the session ends once more", async () => {
    await failingQuery(client, unauthorized())
    client.setQueryData(qk.auth, OWNER)
    await failingQuery(client, unauthorized())
    expect(toast.message).toHaveBeenCalledTimes(2)
  })
})

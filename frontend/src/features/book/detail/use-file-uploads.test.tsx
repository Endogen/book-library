import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { testQueryClient } from "@/test/render"
import { useFileUploads } from "./use-file-uploads"

vi.mock("@/lib/upload", async (orig) => ({ ...(await orig<typeof import("@/lib/upload")>()), uploadFile: vi.fn().mockResolvedValue({}) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

describe("useFileUploads", () => {
  it("refreshes the collection lists too, since a list row says whether a book has a digital copy", async () => {
    const client = testQueryClient()
    const invalidate = vi.spyOn(client, "invalidateQueries")
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useFileUploads("b1"), { wrapper })
    await act(() => result.current.add([new File(["x"], "a.epub")]))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["books"] })
  })
})

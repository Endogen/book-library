import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, type RenderOptions } from "@testing-library/react"
import type { ReactElement, ReactNode } from "react"

export function testQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
}

export function renderWithProviders(ui: ReactElement, opts: RenderOptions & { client?: QueryClient; wrapper?: never } = {}) {
  const client = opts.client ?? testQueryClient()
  const Wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, ...render(ui, { wrapper: Wrapper, ...opts }) }
}

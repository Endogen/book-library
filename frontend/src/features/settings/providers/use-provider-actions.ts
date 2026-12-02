"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { qk } from "@/lib/api/keys"
import { providersApi } from "@/lib/api/resources"
import type { Provider } from "@/lib/api/schemas"
import { priorityUpdates } from "./provider-rules"

/** Enable/disable, default and priority changes. Errors surface the backend's own explanation. */
export function useProviderActions() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: qk.providers })
  const toggle = useMutation({
    mutationFn: ({ provider, enabled }: { provider: Provider; enabled: boolean }) => providersApi.update(provider.key, { enabled }),
    onSuccess: (_r, { provider, enabled }) => toast.success(`${provider.name} ${enabled ? "enabled" : "disabled"}.`),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  })
  const makeDefault = useMutation({
    mutationFn: (provider: Provider) => providersApi.update(provider.key, { is_default: true }),
    onSuccess: (_r, provider) => toast.success(`${provider.name} is now the default provider.`),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  })
  const reorder = useMutation({
    mutationFn: async (ordered: Provider[]) => {
      for (const { key, priority } of priorityUpdates(ordered)) await providersApi.update(key, { priority })
    },
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  })
  return { toggle, makeDefault, reorder }
}

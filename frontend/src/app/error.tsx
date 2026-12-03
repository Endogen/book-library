"use client"

import { useEffect } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageShell } from "@/components/codex/PageShell"
import { Button } from "@/components/ui/button"
import { isApiError } from "@/lib/api/errors"

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  const detail = isApiError(error) ? error.message : "Something went wrong while turning the page."
  return (
    <PageShell width="prose" className="py-16">
      <EmptyState
        role="alert"
        level={1}
        title="A page came loose"
        description={detail}
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </PageShell>
  )
}

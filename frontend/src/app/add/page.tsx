import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { AddMethods } from "@/features/add/add-methods"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Add a book" }

export default function Page() {
  return (
    <PageShell width="prose">
      <PageHeader eyebrow="Owner" title="Add a book" description="Pick the quickest way to catalogue it." />
      <RequireAuth>
        <AddMethods />
      </RequireAuth>
    </PageShell>
  )
}

import { PageHeader } from "@/components/codex/PageShell"
import { AddMethods } from "@/features/add/add-methods"
import { AddRoute } from "@/features/add/add-route"

export const metadata = { title: "Add a book" }

export default function Page() {
  return (
    <AddRoute width="default">
      <PageHeader eyebrow="Owner" title="Add a book" description="Pick the quickest way to catalogue it." />
      <AddMethods />
    </AddRoute>
  )
}

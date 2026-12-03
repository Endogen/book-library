import { PageHeader } from "@/components/codex/PageShell"
import { AddMethods, AddRoute } from "@/features/add"

export const metadata = { title: "Add a book" }

export default function Page() {
  return (
    <AddRoute width="default">
      <PageHeader eyebrow="Owner" title="Add a book" description="Pick the quickest way to catalogue it." />
      <AddMethods />
    </AddRoute>
  )
}

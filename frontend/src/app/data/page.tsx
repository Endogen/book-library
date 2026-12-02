import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Import & export" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Owner" title="Import & export" note="Whole-library and selection export, and idempotent import of .codex files, arrive with the data wave." />
    </RequireAuth>
  )
}

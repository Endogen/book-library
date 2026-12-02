import { AddRoute } from "@/features/add/add-route"
import { ManualFlow } from "@/features/add/manual/manual-flow"

export const metadata = { title: "Add by hand" }

export default function Page() {
  return (
    <AddRoute>
      <ManualFlow />
    </AddRoute>
  )
}

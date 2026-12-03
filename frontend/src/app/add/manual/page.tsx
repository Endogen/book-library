import { AddRoute, ManualFlow } from "@/features/add"

export const metadata = { title: "Add by hand" }

export default function Page() {
  return (
    <AddRoute>
      <ManualFlow />
    </AddRoute>
  )
}

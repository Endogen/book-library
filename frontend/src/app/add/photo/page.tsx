import { AddRoute, PhotoFlow } from "@/features/add"

export const metadata = { title: "Photograph a cover" }

export default function Page() {
  return (
    <AddRoute>
      <PhotoFlow />
    </AddRoute>
  )
}

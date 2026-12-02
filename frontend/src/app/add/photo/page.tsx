import { AddRoute } from "@/features/add/add-route"
import { PhotoFlow } from "@/features/add/photo/photo-flow"

export const metadata = { title: "Photograph a cover" }

export default function Page() {
  return (
    <AddRoute>
      <PhotoFlow />
    </AddRoute>
  )
}

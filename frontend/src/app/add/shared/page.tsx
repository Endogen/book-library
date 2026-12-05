import { AddRoute, SharedChoice } from "@/features/add"

export const metadata = { title: "A shared picture" }

export default function Page() {
  return (
    <AddRoute width="default">
      <SharedChoice />
    </AddRoute>
  )
}

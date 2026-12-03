import { AddRoute, BarcodeFlow } from "@/features/add"

export const metadata = { title: "Add by barcode" }

export default function Page() {
  return (
    <AddRoute>
      <BarcodeFlow />
    </AddRoute>
  )
}

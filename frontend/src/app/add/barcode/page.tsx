import { AddRoute } from "@/features/add/add-route"
import { BarcodeFlow } from "@/features/add/barcode/barcode-flow"

export const metadata = { title: "Add by barcode" }

export default function Page() {
  return (
    <AddRoute>
      <BarcodeFlow />
    </AddRoute>
  )
}

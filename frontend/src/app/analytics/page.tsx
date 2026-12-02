import { PlannedPage } from "@/components/shell/planned-page"

export const metadata = { title: "Analytics" }

export default function Page() {
  return (
    <PlannedPage
      eyebrow="Analytics"
      title="Your library, measured"
      note="Dashboards, the explorer, insights and data-quality reports arrive with the analytics wave. The shared filter codec in src/lib/filters already speaks the same URL language."
    />
  )
}

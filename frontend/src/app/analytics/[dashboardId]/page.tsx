import { Suspense } from "react"
import { DashboardPage } from "@/features/analytics/dashboard/dashboard-page"

export const metadata = { title: "Dashboard · Analytics" }

async function Dashboard({ params }: { params: PageProps<"/analytics/[dashboardId]">["params"] }) {
  const { dashboardId } = await params
  return <DashboardPage dashboardKey={dashboardId} />
}

export default function Page({ params }: PageProps<"/analytics/[dashboardId]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-muted/50" aria-busy="true" aria-label="Loading dashboard" />}>
      <Dashboard params={params} />
    </Suspense>
  )
}

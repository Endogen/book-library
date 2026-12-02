import { DashboardPage } from "@/features/analytics/dashboard/dashboard-page"

export const metadata = { title: "Dashboard · Analytics" }

export default async function Page({ params }: PageProps<"/analytics/[dashboardId]">) {
  const { dashboardId } = await params
  return <DashboardPage dashboardKey={dashboardId} />
}

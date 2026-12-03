import { Suspense } from "react"
import { LoginPage } from "@/features/auth"

export const metadata = { title: "Sign in" }

export default function Page() {
  return (
    <Suspense>
      <LoginPage />
    </Suspense>
  )
}

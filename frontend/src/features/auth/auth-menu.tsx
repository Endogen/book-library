"use client"

import { KeyRound, LogOut, Settings, UserRound } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"
import { useAuthUi } from "./auth-ui"

/** Header account control: "Sign in" for visitors, an owner menu with sign-out otherwise. */
export function AuthMenu() {
  const { isLoading, authenticated, setupRequired, logout } = useAuth()
  const { openLogin } = useAuthUi()
  const router = useRouter()

  if (isLoading) return <Skeleton className="size-9 touch:size-11" />
  if (!authenticated) {
    return (
      <Button variant="outline" size="sm" onClick={openLogin} className="touch:h-11 max-sm:px-2.5">
        <KeyRound aria-hidden="true" />
        <span className="max-sm:sr-only">{setupRequired ? "Set up" : "Sign in"}</span>
      </Button>
    )
  }
  const signOut = () => logout.mutate(undefined, { onSuccess: () => toast.success("Signed out. The library is read-only again.") })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Owner menu" />}>
        <UserRound aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="eyebrow px-2 py-1.5">Owner</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => router.push("/settings")}>
            <Settings aria-hidden="true" /> Settings
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={signOut}>
            <LogOut aria-hidden="true" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

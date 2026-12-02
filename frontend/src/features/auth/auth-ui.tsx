"use client"

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useAuth } from "@/lib/api/hooks"
import { LoginForm } from "./login-form"

interface AuthUi {
  /** Opens the global login dialog (also used for first-run setup). */
  openLogin: () => void
  closeLogin: () => void
}

const AuthUiContext = createContext<AuthUi | null>(null)

export function useAuthUi(): AuthUi {
  const ctx = useContext(AuthUiContext)
  if (!ctx) throw new Error("useAuthUi must be used inside <AuthUiProvider>")
  return ctx
}

function LoginDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { setupRequired } = useAuth()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <p className="eyebrow">Owner access</p>
          <DialogTitle>{setupRequired ? "Set up Codex" : "Sign in"}</DialogTitle>
          <DialogDescription>
            {setupRequired
              ? "Choose the admin password that protects every change to your library."
              : "Browsing is open to everyone. Adding, editing and importing needs the owner password."}
          </DialogDescription>
        </DialogHeader>
        <LoginForm onSuccess={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

export function AuthUiProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const openLogin = useCallback(() => setOpen(true), [])
  const closeLogin = useCallback(() => setOpen(false), [])
  const value = useMemo(() => ({ openLogin, closeLogin }), [openLogin, closeLogin])
  return (
    <AuthUiContext.Provider value={value}>
      {children}
      <LoginDialog open={open} onOpenChange={setOpen} />
    </AuthUiContext.Provider>
  )
}

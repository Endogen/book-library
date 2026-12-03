"use client"

import { useState } from "react"
import { FieldGroup } from "@/components/codex/FormBlocks"
import { ConnectGuide } from "./connect-guide"
import { TOOL_GROUPS } from "./snippets"
import { TokensSection } from "./tokens-section"

function ToolCatalogue() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {TOOL_GROUPS.map((group) => (
        <section key={group.title} className="border border-border bg-paper-raised p-4">
          <h4 className="font-display text-base font-medium">{group.title}</h4>
          <p className="mb-2 text-xs text-muted-foreground">{group.summary}</p>
          <ul className="grid grid-cols-1 gap-1.5">
            {group.tools.map((tool) => (
              <li key={tool.name} className="text-sm">
                <code className="mr-1.5 bg-muted px-1 py-0.5 font-mono text-xs dark:bg-sunken">{tool.name}</code>
                <span className="text-muted-foreground">{tool.blurb}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function ApiPanel() {
  // Lifted so "Use it in the connect guide" in the one-time dialog can fill the guide. Memory only.
  const [guideToken, setGuideToken] = useState("")
  return (
    <div className="grid grid-cols-1 gap-8">
      <FieldGroup title="API tokens" description="Tokens let agents and scripts make changes without your password. Reading the library never needs one.">
        <TokensSection onUseToken={setGuideToken} />
      </FieldGroup>
      <FieldGroup title="Connect an AI agent" description="Codex speaks the Model Context Protocol over HTTP. These snippets use this site's own address.">
        <ConnectGuide token={guideToken} onTokenChange={setGuideToken} />
      </FieldGroup>
      <FieldGroup title="What an agent can do" description="The same operations the website uses, as tools an agent can call. Destructive ones ask for confirmation.">
        <ToolCatalogue />
      </FieldGroup>
    </div>
  )
}

import Link from "next/link"
import { Fragment } from "react"
import { parseMarkdown, type Block, type Inline } from "../model/markdown-lite"

function Inlines({ items }: { items: Inline[] }) {
  return (
    <>
      {items.map((i, k) => {
        switch (i.kind) {
          case "strong":
            return <strong key={k}>{i.text}</strong>
          case "em":
            return <em key={k}>{i.text}</em>
          case "code":
            return (
              <code key={k} className="bg-muted px-1 font-mono text-[0.85em]">
                {i.text}
              </code>
            )
          case "link":
            return i.href.startsWith("/") ? (
              <Link key={k} href={i.href} className="text-brass-text underline underline-offset-2">
                {i.text}
              </Link>
            ) : (
              <a key={k} href={i.href} rel="noreferrer noopener" target="_blank" className="text-brass-text underline underline-offset-2">
                {i.text}
              </a>
            )
          default:
            return <Fragment key={k}>{i.text}</Fragment>
        }
      })}
    </>
  )
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "heading") {
    const Tag = block.level === 1 ? "h3" : "h4"
    return (
      <Tag className="font-display text-base font-medium">
        <Inlines items={block.inlines} />
      </Tag>
    )
  }
  if (block.kind === "list") {
    return (
      <ul className="list-disc space-y-0.5 pl-5">
        {block.items.map((item, k) => (
          <li key={k}>
            <Inlines items={item} />
          </li>
        ))}
      </ul>
    )
  }
  return (
    <p>
      <Inlines items={block.inlines} />
    </p>
  )
}

/** Markdown-lite text card (notes, explanations, links to other analytics pages). */
export function TextWidget({ markdown }: { markdown: string }) {
  const blocks = parseMarkdown(markdown)
  if (blocks.length === 0) return <p className="text-sm text-muted-foreground">Empty note. Edit the dashboard to add text.</p>
  return (
    <div className="max-w-prose space-y-2 text-sm leading-relaxed">
      {blocks.map((b, k) => (
        <BlockView key={k} block={b} />
      ))}
    </div>
  )
}

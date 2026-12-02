/**
 * Tiny markdown subset for text widgets: headings (#, ##), bullet lists (- ), paragraphs, **bold**, *italic*, `code`
 * and [links](/path). Parsed into a plain tree so React renders it without dangerouslySetInnerHTML.
 */
export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong" | "em" | "code"; text: string }
  | { kind: "link"; text: string; href: string }

export type Block =
  | { kind: "heading"; level: 1 | 2; inlines: Inline[] }
  | { kind: "paragraph"; inlines: Inline[] }
  | { kind: "list"; items: Inline[][] }

const TOKEN = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g

/** Only same-site paths and https links become anchors; anything else stays plain text. */
export const safeHref = (href: string): boolean => (href.startsWith("/") && !href.startsWith("//")) || href.startsWith("https://")

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) })
    if (m[1] !== undefined) out.push({ kind: "strong", text: m[1] })
    else if (m[2] !== undefined) out.push({ kind: "em", text: m[2] })
    else if (m[3] !== undefined) out.push({ kind: "code", text: m[3] })
    else out.push(safeHref(m[5]) ? { kind: "link", text: m[4], href: m[5] } : { kind: "text", text: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) })
  return out
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  let list: Inline[][] | null = null
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", inlines: parseInline(paragraph.join(" ")) })
    if (list) blocks.push({ kind: "list", items: list })
    paragraph = []
    list = null
  }
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    const heading = /^(#{1,2})\s+(.*)$/.exec(line)
    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (!line) flush()
    else if (heading) {
      flush()
      blocks.push({ kind: "heading", level: heading[1].length as 1 | 2, inlines: parseInline(heading[2]) })
    } else if (bullet) {
      if (paragraph.length) flush()
      list = [...(list ?? []), parseInline(bullet[1])]
    } else {
      if (list) flush()
      paragraph.push(line)
    }
  }
  flush()
  return blocks
}

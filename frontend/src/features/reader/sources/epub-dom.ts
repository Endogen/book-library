const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`)

/** Wraps every occurrence of `query` inside `root` in <mark class="ep-hit">, touching text nodes only. */
export function highlightTextNodes(root: Element | null, query: string): number {
  const needle = query.trim()
  if (!root || !needle) return 0
  const re = new RegExp(escapeRegExp(needle), "gi")
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n instanceof Text && n.data.toLowerCase().includes(needle.toLowerCase())) nodes.push(n)
  let count = 0
  for (const node of nodes) {
    const frag = root.ownerDocument.createDocumentFragment()
    let last = 0
    node.data.replace(re, (m, offset: number) => {
      frag.append(node.data.slice(last, offset))
      const mark = root.ownerDocument.createElement("mark")
      mark.className = "ep-hit"
      mark.textContent = m
      frag.append(mark)
      last = offset + m.length
      count++
      return m
    })
    frag.append(node.data.slice(last))
    node.replaceWith(frag)
  }
  return count
}

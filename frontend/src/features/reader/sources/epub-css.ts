/** Styles of an EPUB page: a column flow whose typography comes from the reader's custom properties. */

export const COLUMN_GAP = 48

export function epubBaseCss(width: number, height: number): string {
  return `
:host{display:block;overflow:hidden;contain:paint}
*{box-sizing:border-box}
.ep-view{width:${width}px;height:${height}px;overflow:hidden;position:relative}
.ep-flow{width:${width}px;height:${height}px;column-width:${width}px;column-gap:${COLUMN_GAP}px;column-fill:auto;
  font-family:var(--rd-font);font-size:var(--rd-size);line-height:var(--rd-lh);color:var(--rd-ink);text-align:var(--rd-align);
  letter-spacing:var(--rd-letter);word-spacing:var(--rd-word);hyphens:auto;-webkit-hyphens:auto;overflow-wrap:break-word;
  font-kerning:normal;font-variant-ligatures:common-ligatures;text-rendering:optimizeLegibility;orphans:2;widows:2}
.ep-flow>:first-child{margin-top:0}
p{margin:0;text-indent:1.4em}
h1+p,h2+p,h3+p,h4+p,hr+p,blockquote p:first-child{text-indent:0}
h1,h2,h3,h4,h5,h6{font-family:var(--rd-font);font-weight:600;line-height:1.2;margin:1.1em 0 .6em;text-indent:0;break-after:avoid;hyphens:manual;text-wrap:balance}
h1{font-size:1.6em;text-align:center}h2{font-size:1.32em}h3{font-size:1.14em}h4,h5,h6{font-size:1em}
blockquote{margin:1em 0 1em 1.2em;font-style:italic}
ul,ol{margin:.8em 0;padding-left:1.4em}li{margin:.2em 0}
pre,code{font-family:var(--font-geist-mono),ui-monospace,monospace;font-size:.88em}
pre{white-space:pre-wrap;margin:1em 0;break-inside:avoid;text-align:left}
hr{border:0;border-top:1px solid var(--rd-rule);margin:1.4em 25%}
img,svg,image{max-width:100%;max-height:${height}px;height:auto;object-fit:contain}
img{display:block;margin:.6em auto;break-inside:avoid}
figure{margin:1em 0;break-inside:avoid;text-indent:0}figcaption{font-size:.85em;color:var(--rd-muted);text-align:center}
table{max-width:100%;border-collapse:collapse;break-inside:avoid;font-size:.9em}td,th{border:1px solid var(--rd-rule);padding:.25em .5em;text-align:left}
a{color:var(--rd-accent);text-decoration:underline;text-underline-offset:.15em;cursor:pointer}
sup,sub{line-height:0}
mark.ep-hit{background:var(--rd-mark);color:inherit;padding:0 .08em;border-radius:1px}
`
}

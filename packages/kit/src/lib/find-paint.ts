/** What each search on the page has painted, by its owner. */
const painted = new Map<object, { all: readonly Range[]; current: Range | null }>()

let reachChecked = false
/**
 * Before the first paint: the styles colour the styled root's highlights, and an engine that does
 * not hand them down (css-pseudo's highlight inheritance) would paint nothing on `text`, the
 * element of a hit. There the same colours go on every element. Asking for a name nobody styles
 * tells an answer from no answer.
 */
function reachEveryElement(text: Element) {
  if (reachChecked || !("adoptedStyleSheets" in document)) return
  reachChecked = true
  const wash = (name: string) => getComputedStyle(text, `::highlight(${name})`).backgroundColor
  if (wash("pk-find") !== wash("pk-find-unstyled")) return
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(
    `::highlight(pk-find) { background-color: var(--find-hit); color: inherit; }
     ::highlight(pk-find-current) { background-color: var(--find-current); color: inherit; }`
  )
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

function write(name: string, ranges: readonly Range[]) {
  if (ranges.length === 0) {
    CSS.highlights.delete(name)
    return
  }
  const highlight = new Highlight()
  for (const range of ranges) highlight.add(range)
  CSS.highlights.set(name, highlight)
}

/**
 * Paints the hits of your own search as `useFind` paints its own: a wash on each, a stronger one on
 * `hits[current]` (-1 for none). The page has one highlight per name, so every search paints as an
 * `owner`, an object of its own: its next call replaces what it painted, an empty list clears it,
 * and what another search painted stays. Without the CSS Custom Highlight API nothing is painted.
 */
export function paintFind(owner: object, hits: readonly Range[], current: number): void {
  if (typeof CSS === "undefined" || CSS.highlights === undefined) return
  if (hits.length === 0) {
    if (!painted.delete(owner)) return
  } else {
    painted.set(owner, { all: hits.filter((_, i) => i !== current), current: hits[current] ?? null })
    const text = hits[0]!.startContainer.parentElement
    if (text) reachEveryElement(text)
  }
  const paints = [...painted.values()]
  write("pk-find", paints.flatMap((paint) => paint.all))
  write("pk-find-current", paints.flatMap((paint) => paint.current ?? []))
}

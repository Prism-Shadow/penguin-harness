// The shape of an org chart (components/org-chart.tsx): where each box stands in the room there is.

/** One box of the chart and the ones under it. */
export interface OrgChartNode {
  id: string
  children?: readonly OrgChartNode[]
}

// Where a box stands. Lengths across are in boxes, a box and the gap beside it being 1.
export interface OrgChartPlace {
  node: OrgChartNode
  // Its level, from 0.
  depth: number
  // From the chart's start edge to the box's.
  x: number
  // How far its line runs to the box above it: negative when that one is nearer the start. Null for a top.
  to: number | null
  // What hangs under it as a list, in place of boxes side by side.
  list: readonly OrgChartNode[]
}

export interface OrgChartLayout {
  // Each box that is not in a list, a manager before their reports.
  places: OrgChartPlace[]
  // Lists side by side under a single top whose reports don't fit side by side.
  lists: { nodes: readonly OrgChartNode[]; x: number; to: number }[]
  // How wide the chart is, in boxes.
  width: number
}

export const under = (node: OrgChartNode) => node.children ?? []

const depthOf = (nodes: readonly OrgChartNode[]): number =>
  nodes.reduce((deepest, node) => Math.max(deepest, 1 + depthOf(under(node))), 0)

const sizeOf = (nodes: readonly OrgChartNode[]): number => nodes.reduce((sum, node) => sum + 1 + sizeOf(under(node)), 0)

// The tidy tree: each box over the middle of its reports, and parts as near as every level allows.
function tidy(nodes: readonly OrgChartNode[], stackFrom: number): OrgChartLayout {
  type Part = { places: OrgChartPlace[]; first: number[]; last: number[] }
  const beside = (parts: Part[], depth: number): Part & { tops: number[] } => {
    const whole: Part & { tops: number[] } = { places: [], first: [], last: [], tops: [] }
    for (const part of parts) {
      let shift = parts[0] === part ? 0 : -Infinity
      part.first.forEach((x, level) => {
        if (whole.last[level] !== undefined) shift = Math.max(shift, whole.last[level] + 1 - x)
      })
      whole.tops.push(part.first[depth]! + shift)
      part.places.forEach((place) => whole.places.push({ ...place, x: place.x + shift }))
      part.first.forEach((x, level) => {
        whole.first[level] = Math.min(whole.first[level] ?? Infinity, x + shift)
        whole.last[level] = part.last[level]! + shift
      })
    }
    return whole
  }
  const place = (node: OrgChartNode, depth: number): Part => {
    const own = { node, depth, x: 0, to: null, list: depth >= stackFrom ? under(node) : [] }
    const first: number[] = []
    first[depth] = 0
    if (own.list.length > 0 || under(node).length === 0) return { places: [own], first, last: [...first] }
    const below = beside(under(node).map((child) => place(child, depth + 1)), depth + 1)
    const x = (below.tops[0]! + below.tops[below.tops.length - 1]!) / 2
    below.first[depth] = below.last[depth] = x
    const children = new Set(under(node))
    return {
      places: [{ ...own, x }, ...below.places.map((p) => (children.has(p.node) ? { ...p, to: x - p.x } : p))],
      first: below.first,
      last: below.last,
    }
  }
  const { places } = beside(nodes.map((node) => place(node, 0)), 0)
  const start = Math.min(...places.map((p) => p.x))
  const end = Math.max(...places.map((p) => p.x))
  return { places: places.map((p) => ({ ...p, x: p.x - start })), lists: [], width: end - start + 1 }
}

// Deals the nodes into lists of about the same length, in their order.
function deal(nodes: readonly OrgChartNode[], lists: number): OrgChartNode[][] {
  const total = sizeOf(nodes)
  const dealt: OrgChartNode[][] = [[]]
  let before = 0
  nodes.forEach((node, i) => {
    const last = dealt[dealt.length - 1]!
    const open = lists - dealt.length
    // The next list begins at its share of the whole, or when the rest are needed to fill the lists.
    if (last.length > 0 && open > 0 && (before >= (total * dealt.length) / lists || nodes.length - i <= open))
      dealt.push([node])
    else last.push(node)
    before += sizeOf([node])
  })
  return dealt
}

// The least width of a box and the gap beside it, in rem: `.pk-org-chart` in style-penguin.css.
export const ITEM_MIN = 11.5
export const GAP = 1.5
// The least a box in a list keeps of it, and what each list takes at its start.
const LISTED_MIN = 10
const INDENT = 1.5

// How many boxes fit across when lists `depth` deep hang in them: a deep list needs a wider box,
// so that its last boxes still say more than a name.
const roomWith = (room: number, depth: number) =>
  (room * (ITEM_MIN + GAP)) / (Math.max(ITEM_MIN, LISTED_MIN + INDENT * depth) + GAP)

// The widest shape that fits `room` boxes across. The deepest level turns into lists first, whole
// levels at a time, so people of one level always look alike.
export function orgChartLayout(nodes: readonly OrgChartNode[], room: number): OrgChartLayout {
  if (nodes.length === 0) return { places: [], lists: [], width: 0 }
  const levels = depthOf(nodes)
  for (let stackFrom = levels; stackFrom > 0; stackFrom -= 1) {
    const layout = tidy(nodes, stackFrom)
    if (layout.width <= roomWith(room, Math.max(0, levels - 1 - stackFrom))) return layout
  }
  const [top] = nodes
  const count = Math.max(1, Math.min(Math.floor(roomWith(room, levels - 1)), nodes.length > 1 ? nodes.length : under(top!).length))
  if (nodes.length > 1) {
    // Several tops: rows of them, each with its list.
    const places = nodes.map((node, i) => ({ node, depth: Math.floor(i / count), x: i % count, to: null, list: under(node) }))
    return { places, lists: [], width: count }
  }
  if (count === 1) return tidy(nodes, 0)
  const dealt = deal(under(top!), count)
  const x = (dealt.length - 1) / 2
  return {
    places: [{ node: top!, depth: 0, x, to: null, list: [] }],
    lists: dealt.map((list, i) => ({ nodes: list, x: i, to: x - i })),
    width: dealt.length,
  }
}

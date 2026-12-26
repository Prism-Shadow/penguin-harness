import { idHash, type KindColor } from "./kind-color"

/**
 * The Agent drawing. The palette and accessory order and the FNV-1a split match the
 * original Agent avatars, so an Agent retains its colour and outfit across surfaces and renames.
 * Each row holds the tile, coat, face, ink and blush. The accessory uses the opposite coat.
 */
const PALETTE = [
  ["light-dark(#ffebe9, #422522)", "light-dark(#cc6661, #ffb0a9)", "#fff6f0", "#482f28", "#ffb2b9"],
  ["light-dark(#ffece1, #402718)", "light-dark(#b56124, #e6a176)", "#fff7ee", "#473025", "#feb3b4"],
  ["light-dark(#f9efda, #382c11)", "light-dark(#ae8100, #e6c27a)", "#fdf7ed", "#453224", "#fab6b2"],
  ["light-dark(#eef3dd, #2c3116)", "light-dark(#748410, #adbc71)", "#fbf8ee", "#413325", "#f5b9b4"],
  ["light-dark(#e4f6e4, #1f3420)", "light-dark(#4e9a52, #9ed99f)", "#f8f9ef", "#3e3428", "#f0bbb8"],
  ["light-dark(#ddf7ee, #12352b)", "light-dark(#008f72, #69c8ab)", "#f7f9f2", "#3c352b", "#edbbbe"],
  ["light-dark(#daf7f8, #0a3537)", "light-dark(#00999f, #6fdbe1)", "#f6f9f4", "#3b352f", "#ebbbc4"],
  ["light-dark(#e2f3ff, #163142)", "light-dark(#0083bd, #72bceb)", "#f8f8f6", "#3c3433", "#edb9ca"],
  ["light-dark(#eaf0ff, #242d45)", "light-dark(#6785d8, #b0c6ff)", "#faf8f6", "#3f3334", "#f2b7ca"],
  ["light-dark(#f2edff, #302942)", "light-dark(#8467bd, #baa5ea)", "#fcf7f6", "#423133", "#f6b4ca"],
  ["light-dark(#fce9fb, #3a2639)", "light-dark(#b36bb0, #ebb0e8)", "#fef6f5", "#453030", "#fbb2c5"],
  ["light-dark(#ffeaf1, #40242e)", "light-dark(#b4567d, #e698b5)", "#fff6f3", "#472f2c", "#feb1bf"],
] as const

const ACCESSORIES = ["none", "scarf", "beanie", "cap", "headphones", "sprout", "bow", "glasses"] as const
type AgentAccessory = (typeof ACCESSORIES)[number]

/** The color for kinds nearest to each coat; green goes with teal, as two charted Agents may stand side by side. */
const COAT_COLORS: readonly KindColor[] = [
  "orange", "orange", "olive", "olive", "teal", "teal", "teal", "blue", "blue", "violet", "pink", "pink",
]

const coatOf = (hash: number) => Math.round((hash % 360) / 30) % PALETTE.length

/** The color of an Agent in a chart or on a tag: its penguin's. */
export const agentColorOf = (id: string): KindColor => COAT_COLORS[coatOf(idHash(id))]

function appearance(id: string) {
  const hash = idHash(id)
  const slot = coatOf(hash)
  const [tile, coat, face, mark, blush] = PALETTE[slot]
  const accent = PALETTE[(slot + PALETTE.length / 2) % PALETTE.length][1]
  const accessory = ACCESSORIES[Math.floor(hash / 360) % ACCESSORIES.length]
  const colors = { tile, coat, face, mark, blush, accent, beak: "#f7a83e", line: "#7a5848" }
  return { accessory, colors }
}

type AgentDrawingProps = ReturnType<typeof appearance> & { size: number }

/** Draw larger eyes and a heavier outline at the smallest sizes. */
export function AgentMascot({ id, size }: { id: string; size: number }) {
  const { colors, accessory } = appearance(id)
  return (
    <svg data-slot="agent-mascot" className="size-full" viewBox="0 0 24 24" width="100%" height="100%" aria-hidden>
      <rect width="24" height="24" rx="5" style={{ fill: colors.tile }} />
      <Penguin colors={colors} accessory={accessory} size={size} />
    </svg>
  )
}

/** From this rendered size up the cheeks carry their blush. */
const BLUSH_PX = 20
/** From this rendered size up the features are drawn a step smaller, and the line is lighter. */
const MID_PX = 24
/** From this rendered size up the features are at their true size, and the line at its finest. */
const FINE_PX = 40

/** What covers the top of the head, where the feather curl would stand. */
const HEADWEAR: ReadonlySet<AgentAccessory> = new Set(["beanie", "cap", "headphones", "sprout"])

/** The colour the line is drawn in at `size` px: under 24 px, the eyes' darker brown. */
const lineInk = (size: number): "line" | "mark" => (size < MID_PX ? "mark" : "line")

/** The face's detail at a rendered size, on the 48-unit grid. */
interface Detail {
  /** The line's weight: one of the icon family's. */
  weight: "1" | "1.5" | "2"
  /** Each eye's radius across; it is a tenth taller than wide. */
  eye: number
  /** The beak's size, as a multiple of its true size. */
  beak: number
  /** Whether the beak has a brown rim. */
  rim: boolean
}

function detail(size: number): Detail {
  if (size >= FINE_PX) return { weight: "1", eye: 1.32, beak: 1, rim: true }
  if (size >= MID_PX) return { weight: "1.5", eye: 1.64, beak: 1.2, rim: true }
  return { weight: "2", eye: 2.6, beak: 1.45, rim: false }
}

const round4 = (value: number) => Math.round(value * 1e4) / 1e4

/** Where the eyes sit on the 48-unit grid: the left one's centre, and the right one's x. */
const EYE = { x: 17.8, y: 27, mirror: 30.2 } as const

/**
 * What the penguin wears, over the finished penguin, on the 48-unit grid: filled in the accent and
 * edged by the line the caller has set. Headwear stands a little proud of the head and the scarf
 * of the body, both inside a round tile.
 */
function Accessory({
  colors,
  accessory,
  ink,
}: Pick<AgentDrawingProps, "colors" | "accessory"> & {
  ink: string
}) {
  const fill = { fill: colors.accent }
  switch (accessory) {
    case "scarf":
      return (
        <g style={fill}>
          <path d="M30.8 37L35.2 36L36.8 42L32.4 42.4Z" />
          <path d="M8.4 32.4Q24 39.2 39.6 32.4L40.4 36.2Q24 43.4 7.6 36.2Z" />
        </g>
      )
    case "beanie":
      return (
        <g style={fill}>
          <circle cx="24" cy="5" r="2.8" />
          <path d="M9.4 18.8C9.4 10.8 16 5.8 24 5.8C32 5.8 38.6 10.8 38.6 18.8Z" />
          <rect x="7.8" y="16.2" width="32.4" height="4.4" rx="2.2" />
        </g>
      )
    case "cap":
      return (
        <g style={fill}>
          <path d="M23 16.2H42.4Q44.6 16.2 44.6 18.3Q44.6 20.4 42.4 20.4H23Z" />
          <path d="M10 18.4C10 10.8 16.4 6 24 6C31.6 6 38 10.8 38 18.4Z" />
        </g>
      )
    case "headphones":
      return (
        <g style={fill}>
          <path d="M6.8 22.4C6.8 11.6 14.4 4.4 24 4.4C33.6 4.4 41.2 11.6 41.2 22.4H38.4C38.4 13.2 32 7.2 24 7.2C16 7.2 9.6 13.2 9.6 22.4Z" />
          <rect x="3.8" y="20.8" width="6.8" height="10" rx="3" />
          <rect x="37.4" y="20.8" width="6.8" height="10" rx="3" />
        </g>
      )
    case "sprout":
      return (
        <>
          <path d="M24 8V5" fill="none" />
          <path
            d="M24 5.8C21 6 18.4 4.2 18 1.8C21.2 1.2 23.8 3 24 5.8ZM24 5.8C27 6 29.6 4.2 30 1.8C26.8 1.2 24.2 3 24 5.8Z"
            style={fill}
          />
        </>
      )
    case "bow":
      return (
        <g transform="translate(33.8 11) rotate(24)" style={fill}>
          <path d="M-0.6 0C-2.4-3.2-5.8-3.6-6.6-1.6C-7 0.4-5.8 2.6-3.6 3C-2.2 2.6-1.2 1.4-0.6 0Z" />
          <path d="M0.6 0C2.4-3.2 5.8-3.6 6.6-1.6C7 0.4 5.8 2.6 3.6 3C2.2 2.6 1.2 1.4 0.6 0Z" />
          <circle r="1.6" />
        </g>
      )
    case "glasses": {
      // Round frames clear of the eyes at every size: an accent ring edged by the line, drawn as
      // the line's width with the accent's narrower one over it.
      const frames = (
        <>
          <circle cx={EYE.x} cy={EYE.y} r="4.4" />
          <circle cx={EYE.mirror} cy={EYE.y} r="4.4" />
          <path d="M21.9 25.5Q24 24.3 26.1 25.5" />
        </>
      )
      return (
        <g fill="none">
          <g style={{ stroke: ink }} strokeWidth="2.2">
            {frames}
          </g>
          <g style={{ stroke: colors.accent }} strokeWidth="1">
            {frames}
          </g>
        </g>
      )
    }
    case "none":
      return null
  }
}

/** The penguin on the 48-unit grid: the egg (24 7.6 to 24 43.2) and everything on it. */
function Penguin({ colors, accessory, size }: AgentDrawingProps) {
  const d = detail(size)
  const ink = colors[lineInk(size)]
  const eye = { rx: round4(d.eye), ry: round4(d.eye * 1.1) }
  const beak = { rx: round4(1.9 * d.beak), ry: round4(1.24 * d.beak) }
  return (
    <g transform="scale(0.5)">
      <g
        style={{ stroke: ink }}
        strokeWidth={d.weight}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <g style={{ fill: colors.beak }}>
          <ellipse cx="18.6" cy="43.8" rx="3.6" ry="1.7" />
          <ellipse cx="29.4" cy="43.8" rx="3.6" ry="1.7" />
        </g>
        <g style={{ fill: colors.coat }}>
          <path d="M9.2 25.2C5.6 26 3.6 30 4.6 34.4C7.2 34.4 9.6 32.8 10.8 30Z" />
          <path d="M38.8 25.2C42.4 26 44.4 30 43.4 34.4C40.8 34.4 38.4 32.8 37.2 30Z" />
          <path d="M24 7.6C33.2 7.6 40.8 16.4 40.8 28C40.8 37.6 34.4 43.2 24 43.2C13.6 43.2 7.2 37.6 7.2 28C7.2 16.4 14.8 7.6 24 7.6Z" />
        </g>
        {!HEADWEAR.has(accessory) && <path d="M24 7.8C23.2 5.6 24.4 4 26.6 4.2" fill="none" />}
      </g>
      <path
        d="M24 18.8C21.8 16.6 17.8 16.4 15.2 18.6C11.8 21.6 10.8 27.2 12 32.4C13.4 38 18 41.2 24 41.2C30 41.2 34.6 38 36 32.4C37.2 27.2 36.2 21.6 32.8 18.6C30.2 16.4 26.2 16.6 24 18.8Z"
        style={{ fill: colors.face }}
      />
      {size >= BLUSH_PX && (
        <g style={{ fill: colors.blush }}>
          <ellipse cx="14.4" cy="30.6" rx="2.6" ry="1.56" />
          <ellipse cx="33.6" cy="30.6" rx="2.6" ry="1.56" />
        </g>
      )}
      <g style={{ fill: colors.mark }}>
        <ellipse cx={EYE.x} cy={EYE.y} {...eye} />
        <ellipse cx={EYE.mirror} cy={EYE.y} {...eye} />
      </g>
      {d.rim && (
        <ellipse
          cx="24"
          cy="28.8"
          rx={round4(beak.rx + 0.6)}
          ry={round4(beak.ry + 0.6)}
          style={{ fill: ink }}
        />
      )}
      <ellipse cx="24" cy="28.8" {...beak} style={{ fill: colors.beak }} />
      <g
        style={{ stroke: ink }}
        strokeWidth={d.weight}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <Accessory colors={colors} accessory={accessory} ink={ink} />
      </g>
    </g>
  )
}

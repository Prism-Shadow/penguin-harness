import * as React from "react"

export type Point = { x: number; y: number }
export type Hold = Point & { id: number; route: number; shape: "jug" | "round" | "crimp" | "pinch" | "pocket"; size: number }

/** The wall is 1400 by 640 and stands on a mat; 140 of it are a metre. */
export const WALL = { width: 1400, height: 690, foot: 640, metre: 140 }

/** A route's plastic: its color, its light side, its dark side. */
export const plastic: [body: string, light: string, dark: string][] = [
  ["#f2478f", "#ff8dbb", "#b9246a"],
  ["#ffbf12", "#ffe07a", "#cc8b00"],
  ["#10b39b", "#6fe0cf", "#08796a"],
  ["#2f6cf0", "#8db2ff", "#1947b3"],
  ["#ff6f2c", "#ffac80", "#c4470d"],
]
export const loose: [string, string, string] = ["#a3acb8", "#c6cdd6", "#7a8491"]

/** A route that isn't the chosen one: its plastic pales into the wall and stays opaque. */
export const pale = plastic.map((tone) => tone.map((c) => `color-mix(in oklab, ${c} 46%, var(--wall))`)) as typeof plastic

/** A lump with a soft outline: points round a middle, each a little nearer or farther, joined by curves. */
function lump(seed: number, rx: number, ry: number, n = 8) {
  const at = (i: number) => {
    const k = 0.82 + 0.3 * Math.abs(Math.sin(seed * 12.9898 + (i % n) * 78.233))
    const a = (i / n) * Math.PI * 2
    return [Math.cos(a) * rx * k, Math.sin(a) * ry * k]
  }
  const mid = (i: number) => [(at(i)[0] + at(i + 1)[0]) / 2, (at(i)[1] + at(i + 1)[1]) / 2]
  const f = (p: number[]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`
  return `M${f(mid(0))}${Array.from({ length: n }, (_, i) => `Q${f(at(i + 1))} ${f(mid(i + 1))}`).join("")}Z`
}

const Bolt = ({ x = 0, y = 0 }: Partial<Point>) => (
  <>
    <circle cx={x} cy={y} r={5} fill="#20242b" opacity={0.75} />
    <circle cx={x} cy={y} r={2} fill="#dfe4ec" />
  </>
)

const FADE = "transition-[fill] duration-(--duration-spring-effects-slow)"

/** One hold, as big as its size, in its route's plastic. */
export const HoldShape = React.memo(function HoldShape({ hold, tone }: { hold: Hold; tone: [string, string, string] }) {
  const { id, shape, size: s } = hold
  const [body, light, dark] = tone.map((fill) => ({ fill }))
  const turned = ((id * 67) % 50) - 25
  const [rx, ry] = shape === "crimp" ? [s * 1.35, s * 0.5] : shape === "pinch" ? [s * 0.62, s * 1.3] : shape === "jug" ? [s * 1.2, s * 0.86] : [s, s * 0.94]
  return (
    <g transform={`rotate(${turned})`}>
      <path d={lump(id, rx, ry)} transform={`rotate(${-turned}) translate(5 11) rotate(${turned})`} fill="#141a24" opacity={0.2} />
      <path className={FADE} d={lump(id, rx, ry)} style={dark} />
      <path className={FADE} d={lump(id, rx, ry)} transform={`translate(0 ${-s * 0.1}) scale(0.93)`} style={body} />
      {shape === "jug" ? (
        <path className={FADE} d={`M${-rx * 0.66} ${-ry * 0.2}Q0 ${ry * 0.55} ${rx * 0.66} ${-ry * 0.2}Q0 ${ry * 0.12} ${-rx * 0.66} ${-ry * 0.2}Z`} style={dark} />
      ) : (
        <path className={FADE} d={lump(id + 3, rx * 0.5, ry * 0.42, 6)} transform={`translate(${-rx * 0.24} ${-ry * 0.36})`} style={light} />
      )}
      {shape === "pocket" ? <ellipse cx={rx * 0.2} cy={ry * 0.18} rx={rx * 0.34} ry={ry * 0.3} style={dark} /> : <Bolt x={shape === "crimp" ? rx * 0.3 : 0} y={shape === "jug" ? -ry * 0.45 : ry * 0.12} />}
    </g>
  )
})

/** The boards, their nuts, and the big wedges that are screwed onto them. */
export const Boards = React.memo(function Boards() {
  return (
    <>
      <defs>
        <pattern id="wall-nuts" width={35} height={35} patternUnits="userSpaceOnUse" x={17} y={5}>
          <circle cx={17.5} cy={17.5} r={2.3} className="fill-[#aeb7c4] dark:fill-[#1b1f26]" />
        </pattern>
      </defs>
      <rect width={1400} height={640} className="fill-[#dde3eb] dark:fill-[#39404b]" />
      <rect width={1400} height={640} fill="url(#wall-nuts)" />
      <path d="M280 0V640M560 0V640M840 0V640M1120 0V640M0 213H1400M0 427H1400" className="stroke-[#c6ced9] dark:stroke-[#2b3038]" strokeWidth={2} />
      {wedges.map(([a, b, c, d], i) => (
        <g key={i}>
          <path d={`M${a}L${b}L${c}Z`} transform="translate(8 16)" fill="#141a24" opacity={0.12} />
          <path d={`M${a}L${b}L${d}Z`} className="fill-[#f3f6fa] dark:fill-[#59626f]" />
          <path d={`M${b}L${c}L${d}Z`} className="fill-[#c3ccd8] dark:fill-[#2f353e]" />
          <path d={`M${a}L${c}L${d}Z`} className="fill-[#d2dae4] dark:fill-[#454d59]" />
        </g>
      ))}
      <rect y={640} width={1400} height={50} className="fill-[#26324a] dark:fill-[#141922]" />
      <path d="M0 640H1400" stroke="#3d4d6e" strokeWidth={5} />
      <path d="M350 645V690M700 645V690M1050 645V690" stroke="#1b2438" strokeWidth={3} />
    </>
  )
})
const wedges = [
  ["40 330", "150 250", "210 380", "128 322"],
  ["520 110", "690 60", "640 220", "622 128"],
  ["860 420", "1010 350", "1040 520", "968 432"],
  ["1250 120", "1385 90", "1370 260", "1328 160"],
  ["330 480", "450 430", "470 580", "412 498"],
]

type Limbs = { hands: [Point, Point]; feet: [Point, Point] }
export type Climber = { pose: (limbs: Limbs, height: number) => void }

/** Where the joint between two bones of one length goes, bent to one side. Too far, the limb is straight and stops short. */
function limb(from: Point, to: Point, bone: number, side: number) {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const far = Math.hypot(dx, dy) || 1
  const reach = Math.min(far, bone * 2)
  const end = { x: from.x + (dx / far) * reach, y: from.y + (dy / far) * reach }
  const out = Math.sqrt(Math.max(0, bone * bone - (reach / 2) ** 2)) * side
  const joint = { x: (from.x + end.x) / 2 - (dy / far) * out, y: (from.y + end.y) / 2 + (dx / far) * out }
  return { joint, end }
}

/** Somebody on the wall. Told where the hands and the feet are, the rest of the body follows. */
export function ClimberFigure({ ref }: { ref: React.Ref<Climber> }) {
  const root = React.useRef<SVGGElement>(null)
  React.useImperativeHandle(ref, () => ({
    pose({ hands, feet }, height) {
      const h = (height / 100) * WALL.metre
      const mean = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
      const [up, down] = [mean(...hands), mean(...feet)]
      // The hips hang between the holds, near enough to the feet for the knees to bend.
      const hips = { x: up.x * 0.35 + down.x * 0.65, y: Math.max(down.y - h * 0.4, Math.min(down.y - h * 0.2, up.y + h * 0.52)) }
      const lean = Math.atan2(up.x - hips.x, hips.y - up.y) * 0.6
      const neck = { x: hips.x + Math.sin(lean) * h * 0.3, y: hips.y - Math.cos(lean) * h * 0.3 }
      const el = root.current!
      const part = (name: string) => el.querySelector<SVGElement>(`[data-part=${name}]`)!
      const f = (...p: Point[]) => `M${p.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("L")}`
      const w = h / 231
      for (const [i, side] of [
        [0, -1],
        [1, 1],
      ] as const) {
        const shoulder = { x: neck.x + side * 17 * w, y: neck.y + 6 * w }
        const hip = { x: hips.x + side * 9 * w, y: hips.y }
        const arm = limb(shoulder, hands[i], h * 0.215, side * (hands[i].y < shoulder.y ? 1 : -1))
        const leg = limb(hip, feet[i], h * 0.25, -side)
        part(`sleeve${i}`).setAttribute("d", f(shoulder, mean(shoulder, arm.joint)))
        part(`arm${i}`).setAttribute("d", f(shoulder, arm.joint, arm.end))
        part(`leg${i}`).setAttribute("d", f(hip, leg.joint, leg.end))
        part(`shoe${i}`).setAttribute("d", f({ x: leg.end.x - 7 * w, y: leg.end.y + 2 }, { x: leg.end.x + side * 13 * w, y: leg.end.y + 4 }))
      }
      part("back").setAttribute("d", f({ x: neck.x, y: neck.y + 12 * w }, { x: hips.x, y: hips.y - 6 * w }))
      part("hips").setAttribute("d", f({ x: hips.x - 5 * w, y: hips.y }, { x: hips.x + 5 * w, y: hips.y }))
      const head = part("head")
      head.setAttribute("transform", `translate(${neck.x.toFixed(1)} ${(neck.y - 15 * w).toFixed(1)}) rotate(${((lean * 180) / Math.PI).toFixed(1)}) scale(${w.toFixed(3)})`)
      el.style.setProperty("--w", w.toFixed(3))
    },
  }))
  const skin = "#8d5a3b"
  const wide = (n: number) => ({ strokeWidth: `calc(${n}px * var(--w, 1))` })
  return (
    <g ref={root} fill="none" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none">
      <path data-part="leg0" stroke="#1d2740" style={wide(21)} />
      <path data-part="leg1" stroke="#24304e" style={wide(21)} />
      <path data-part="shoe0" stroke="#e8402a" style={wide(13)} />
      <path data-part="shoe1" stroke="#e8402a" style={wide(13)} />
      <path data-part="arm0" stroke={skin} style={wide(14)} />
      <path data-part="arm1" stroke={skin} style={wide(14)} />
      <path data-part="back" stroke="#fff" style={wide(44)} />
      <path data-part="hips" stroke="#1d2740" style={wide(28)} />
      <path data-part="sleeve0" stroke="#fff" style={wide(20)} />
      <path data-part="sleeve1" stroke="#fff" style={wide(20)} />
      <g data-part="head" stroke="none">
        <circle cy={-9} r={19} fill="#17120f" />
        <circle cx={3} cy={-32} r={9} fill="#17120f" />
        <path d="M-17 1Q0 12 17 1L13 9Q0 17 -13 9Z" fill={skin} />
      </g>
    </g>
  )
}

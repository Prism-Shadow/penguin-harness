import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

/**
 * The flowers, each a head of plain shapes about 100 wide round its own middle, and the paper they
 * are wrapped in. A ring of petals is one shape turned round the middle and drawn as a single path, so
 * a full bunch is some hundred paths and not a thousand.
 */
const ring = (n: number, petal: (turn: (x: number, y: number) => string, degrees: number) => string, from = 0) =>
  Array.from({ length: n }, (_, i) => {
    const degrees = from + (i * 360) / n
    const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)]
    return petal((x, y) => `${(x * cos - y * sin).toFixed(2)} ${(x * sin + y * cos).toFixed(2)}`, degrees)
  }).join("")

/** Petals with an outline of their own: every point of it is turned. */
const petals = (n: number, d: string, from = 0) => ring(n, (turn) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => turn(+x, +y)), from)
/** Round ones, `up` from the middle. */
const rounds = (n: number, up: number, rx: number, ry: number, from = 0) => ring(n, (turn, degrees) => `M${turn(-rx, -up)}A${rx} ${ry} ${degrees} 1 1 ${turn(rx, -up)}A${rx} ${ry} ${degrees} 1 1 ${turn(-rx, -up)}Z`, from)

const peony = (
  <>
    <path d={rounds(9, 31, 19, 19)} fill="#f7a8c4" />
    <path d={rounds(8, 24, 17, 17, 20)} fill="#f07fa8" />
    <path d={rounds(7, 15, 14, 14, 5)} fill="#e45f90" />
    <path d={rounds(5, 8, 10, 10, 30)} fill="#cf4378" />
    <circle r={6} fill="#a92c5d" />
  </>
)
const ranunculus = (
  <>
    <path d={rounds(7, 22, 23, 21)} fill="#ff8a5c" />
    <path d={rounds(6, 15, 18, 16, 25)} fill="#f86a3f" />
    <path d={rounds(5, 9, 14, 12, 10)} fill="#e5502a" />
    <path d={rounds(4, 5, 9, 7, 40)} fill="#c83d1c" />
    <circle r={4} fill="#6d7a2b" />
  </>
)
const tulip = (
  <>
    <path d="M-25 -18C-32 12 -22 34 0 36C22 34 32 12 25 -18C20 -34 12 -40 9 -44C4 -36 2 -32 0 -28C-2 -32 -4 -36 -9 -44C-12 -40 -20 -34 -25 -18Z" fill="#c81f2f" />
    <path d="M-25 -20C-34 10 -22 34 0 36C-12 14 -14 -8 -25 -20Z" fill="#e63946" />
    <path d="M25 -20C34 10 22 34 0 36C12 14 14 -8 25 -20Z" fill="#e63946" />
    <path d="M0 -36C-17 -12 -15 24 0 36C15 24 17 -12 0 -36Z" fill="#f2545f" />
  </>
)
const cornflower = (
  <>
    <path d={petals(11, "M-3 0L-12 -34L-6 -39L-3 -34L0 -46L3 -34L6 -39L12 -34L3 0Z")} fill="#3558d4" />
    <path d={petals(9, "M-3 0L-6 -24L0 -29L6 -24L3 0Z", 17)} fill="#1f3aa6" />
    <path d={rounds(8, 9, 3, 3, 8)} fill="#8e5bd6" />
    <circle r={6} fill="#5a2fa0" />
  </>
)
const anemone = (
  <>
    <path d={petals(7, "M0 4C-25 -10 -23 -46 -4 -48L0 -45L5 -49C24 -44 24 -10 0 4Z")} fill="#fff" />
    <path d={petals(7, "M0 0C-13 -12 -12 -32 0 -37C12 -32 13 -12 0 0Z", 26)} fill="#e8e6f4" />
    <path d={rounds(18, 17, 2.2, 2.2)} fill="#2b2440" />
    <circle r={10} fill="#2b2440" />
    <circle r={5} fill="#4c4270" />
  </>
)
const scabiosa = (
  <>
    <path d={petals(13, "M0 0L-10 -40L-5 -45L0 -40L5 -45L10 -40Z")} fill="#a987ea" />
    <path d={petals(11, "M0 0L-8 -30L0 -34L8 -30Z", 14)} fill="#8a62d8" />
    <circle r={17} fill="#6f47c0" />
    <path d={rounds(9, 11, 2.6, 2.6)} fill="#e4d7fb" />
    <path d={rounds(5, 5, 2.4, 2.4, 20)} fill="#e4d7fb" />
  </>
)
/** A branch, drawn upward from its foot at the middle of the bunch. */
const eucalyptus = (
  <>
    <path d="M0 60C4 20 -4 -20 0 -58" fill="none" stroke="#55786a" strokeWidth={4} strokeLinecap="round" />
    {[44, 24, 4, -16, -35].map((y, i) => (
      <React.Fragment key={y}>
        <ellipse cx={-17 + i * 1.6} cy={y} rx={17 - i * 1.7} ry={12 - i} transform={`rotate(24 ${-17 + i * 1.6} ${y})`} fill={i % 2 ? "#7fa394" : "#6b9282"} />
        <ellipse cx={17 - i * 1.6} cy={y - 8} rx={17 - i * 1.7} ry={12 - i} transform={`rotate(-24 ${17 - i * 1.6} ${y - 8})`} fill={i % 2 ? "#6b9282" : "#93b5a7"} />
      </React.Fragment>
    ))}
    <ellipse cy={-60} rx={7} ry={11} fill="#a7c6b9" />
  </>
)

const heads = { peony, ranunculus, tulip, cornflower, anemone, scabiosa, eucalyptus }
export type Kind = keyof typeof heads
const size: Record<Kind, number> = { peony: 1.42, ranunculus: 1.12, tulip: 1.12, cornflower: 0.98, anemone: 1.16, scabiosa: 1.02, eucalyptus: 1.75 }

/** One flower by itself, for the list. */
export function Flower({ kind, className }: { kind: Kind; className?: string }) {
  return (
    <svg viewBox="-54 -54 108 108" className={className} aria-hidden>
      <g transform={kind === "eucalyptus" ? "scale(0.74)" : undefined}>
        {heads[kind]}
      </g>
    </svg>
  )
}

export type Paper = "cream" | "navy" | "brick" | "moss"
export const papers: Record<Paper, [front: string, fold: string, back: string]> = {
  cream: ["#fffaf0", "#ebe0cd", "#dccfb8"],
  navy: ["#2c4a8a", "#213a70", "#1a2e5a"],
  brick: ["#cf5a43", "#b24833", "#963a28"],
  moss: ["#6f8f5a", "#5a7747", "#486138"],
}

const MIDDLE = { x: 330, y: 286 }
const TIE = { x: 330, y: 606 }

/** Where the stem in a slot has its head: round the middle by the golden angle, so any number of them fills a dome. */
function placeOf(slot: number) {
  const r = 47 * Math.sqrt(slot + 0.12)
  const a = slot * 2.39996 - 1.2
  return { x: MIDDLE.x + Math.cos(a) * r * 1.02, y: MIDDLE.y + Math.sin(a) * r * 0.9 }
}
/** The branches stand round the flowers, one at each side in turn. */
function branchOf(slot: number) {
  const a = [-0.55, 0.5, -1.02, 0.98, -0.12, 0.2, -1.38, 1.34][slot % 8]
  return { x: MIDDLE.x + Math.sin(a) * 214, y: MIDDLE.y + 24 - Math.cos(a) * 208, turn: (a * 180) / Math.PI }
}

export type Stem = { id: number; kind: Kind; slot: number }

/** The bunch as it is now. A press on a flower takes it out. */
export const Bouquet = React.memo(function Bouquet({ stems, paper, tied, onTake, className }: { stems: Stem[]; paper: Paper; tied: boolean; onTake: (id: number) => void; className?: string }) {
  const [front, fold, back] = papers[paper]
  const flowers = stems.filter((s) => s.kind !== "eucalyptus").sort((a, b) => b.slot - a.slot)
  const branches = stems.filter((s) => s.kind === "eucalyptus")
  const fill = "transition-[fill] duration-(--duration-spring-effects-slow)"
  return (
    <svg viewBox="50 30 560 712" className={cn("overflow-visible", className)} aria-hidden>
      {/* The foot of the stems, under the ribbon. */}
      <g strokeWidth={9} strokeLinecap="round">
        {[-58, -34, -12, 12, 36, 60].map((x, i) => (
          <path key={x} d={`M${TIE.x} ${TIE.y}L${TIE.x + x} ${730 - Math.abs(x) * 0.25}`} stroke={i % 2 ? "#4f7d3a" : "#3f6a2e"} />
        ))}
      </g>
      <path className={fill} d="M330 622L108 372L92 214L196 262L330 176L470 258L570 208L552 372Z" fill={back} />
      <path className={fill} d="M330 622L92 214L70 392Z" fill={fold} />
      <path className={fill} d="M330 622L570 208L592 392Z" fill={fold} />
      {branches.map((s) => {
        const at = branchOf(s.slot)
        return <Put key={s.id} kind={s.kind} x={at.x} y={at.y} turned={at.turn} id={s.id} onTake={onTake} />
      })}
      {/* Leaves close the dome, so no paper shows between two flowers. */}
      {turnedLeaves}
      {flowers.map((s) => {
        const at = placeOf(s.slot)
        return <Put key={s.id} kind={s.kind} x={at.x} y={at.y} turned={s.kind === "tulip" ? (at.x - MIDDLE.x) * 0.22 : s.slot * 47} id={s.id} onTake={onTake} />
      })}
      <path className={fill} d="M330 640L70 392L176 452L300 520Z" fill={front} />
      <path className={fill} d="M330 640L592 392L470 446L262 508Z" fill={fold} />
      <path className={fill} d="M330 640L592 392L486 430L286 516Z" fill={front} />
      <path className={fill} d="M330 606L276 706L330 688L386 706Z" fill={front} />
      <path className={fill} d="M330 606L330 688L386 706Z" fill={fold} />
      <rect x={308} y={594} width={44} height={22} rx={7} fill="#d92b3f" />
      <g className="origin-[330px_605px] transition-[scale,opacity] duration-(--duration-spring-expressive-default) ease-(--ease-spring-expressive-default) motion-reduce:transition-none" style={{ scale: tied ? 1 : 0, opacity: tied ? 1 : 0 }}>
        <path d="M330 606L300 690L316 684L324 698Z" fill="#b81f32" />
        <path d="M330 606L366 684L350 680L343 695Z" fill="#b81f32" />
        <path d="M330 604C300 560 250 566 252 600C254 634 304 632 330 606Z" fill="#e23a4e" />
        <path d="M330 604C360 560 410 566 408 600C406 634 356 632 330 606Z" fill="#e23a4e" />
        <path d="M322 604C300 584 274 584 274 600C274 616 300 618 322 606Z" fill="#b81f32" />
        <path d="M338 604C360 584 386 584 386 600C386 616 360 618 338 606Z" fill="#b81f32" />
        <circle cx={330} cy={605} r={13} fill="#f0566a" />
      </g>
    </svg>
  )
})

const turnedLeaves = Array.from({ length: 13 }, (_, i) => {
  const a = -205 + i * 19.2
  return (
    <g key={i} transform={`translate(${MIDDLE.x} ${MIDDLE.y + 14}) rotate(${a + 90})`}>
      <path d="M0 -60C-34 -120 -26 -186 0 -222C26 -186 34 -120 0 -60Z" fill={i % 2 ? "#4c8a45" : "#3b7539"} />
      <path d="M0 -80V-206" stroke="#7fb36a" strokeWidth={3} strokeLinecap="round" />
    </g>
  )
})

const Put = React.memo(function Put({ id, kind, x, y, turned, onTake }: { id: number; kind: Kind; x: number; y: number; turned: number; onTake: (id: number) => void }) {
  const s = size[kind]
  return (
    // ui-allow clickable-box: a second way; the keyboard has the number beside each flower
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} onClick={() => onTake(id)} className="cursor-pointer">
      {/* It grows into its place, and nods under the pointer. */}
      <g className="transition-[scale,rotate] duration-(--duration-spring-expressive-default) ease-(--ease-spring-expressive-default) hover:scale-108 hover:rotate-8 motion-reduce:transition-none starting:scale-0">
        <g transform={`scale(${s}) rotate(${turned.toFixed(1)})`}>
          {kind === "eucalyptus" ? null : <circle cx={0} cy={0} r={43} transform={`rotate(${-turned.toFixed(1)}) translate(3 7)`} fill="#1c1400" opacity={0.16} />}
          {heads[kind]}
        </g>
      </g>
    </g>
  )
})

"use client"

import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"
import * as React from "react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import { usePresence } from "../lib/presence"

// At rest the ball is whole inside its area at every width: 16px in from the edge, and in an area
// too narrow for that, as far in as fits, never past the opposite edge.
/**
 * A round button that floats over a page and that the reader can move: dragged, it settles against
 * the nearer side edge; dropped on an edge, or with its × pressed, it tucks into a slim handle
 * there, which brings it back.
 *
 * `FloatingBall` is the area it moves in: it fills its nearest positioned ancestor and lets every
 * press it does not need through to the page. `FloatingBallTrigger` is the ball. Where it rests is
 * `value` / `defaultValue` (`{ side, y, tucked }`); each drop, tuck and untuck calls
 * `onValueChange` once.
 *
 * `tuckable={false}` keeps it in sight, for a ball that is the way out of something: no ×, a drop
 * on an edge leaves it whole beside that edge, and a value that says tucked is read as not tucked.
 *
 * `hideBelow` takes the ball and its handle away while the area is narrower than that many pixels,
 * for a pane where a floating control would sit on the text.
 */
type FloatingBallValue = {
  side: "left" | "right"
  /** 0 at the top of the area, 1 at the bottom. */
  y: number
  tucked: boolean
}

/** The ball's size follows the text size, so its place is worked out in CSS from the box it has. */
const BALL = "var(--floating-ball-size)"
const INSET = 16
/** The least the resting ball keeps from either side edge, however narrow its area. */
const MIN_INSET = 8
const TUCK_ZONE = 24
const DRAG_THRESHOLD = 4

type FloatingBallContextValue = {
  value: FloatingBallValue
  commit: (next: FloatingBallValue) => void
  areaRef: React.RefObject<HTMLDivElement | null>
  ballRef: React.RefObject<HTMLDivElement | null>
  handleRef: React.RefObject<HTMLButtonElement | null>
  tuckable: boolean
  drag: { x: number; y: number } | null
  setDrag: (point: { x: number; y: number } | null) => void
}

const placeOf = ({ side, y, tucked }: FloatingBallValue) => `${side} ${y} ${tucked}`

const FloatingBallContext = React.createContext<FloatingBallContextValue | null>(null)

function useFloatingBall() {
  const context = React.useContext(FloatingBallContext)
  if (!context) throw new Error("FloatingBallTrigger must be used within a FloatingBall.")
  return context
}

function FloatingBall({
  className,
  value: valueProp,
  defaultValue = { side: "right", y: 0.75, tucked: false },
  onValueChange,
  tuckable = true,
  hideBelow,
  showLabel,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue"> & {
  value?: FloatingBallValue
  defaultValue?: FloatingBallValue
  onValueChange?: (value: FloatingBallValue) => void
  /** Whether the reader can put it away into its edge. */
  tuckable?: boolean
  hideBelow?: number
  /** The handle's name: "Show launcher". */
  showLabel?: string
}) {
  const t = useKitStrings()
  const [valueState, setValueState] = React.useState(defaultValue)
  const asked = valueProp ?? valueState
  const value = asked.tucked && !tuckable ? { ...asked, tucked: false } : asked
  const areaRef = React.useRef<HTMLDivElement>(null)
  const ballRef = React.useRef<HTMLDivElement>(null)
  const handleRef = React.useRef<HTMLButtonElement>(null)
  const [drag, setDrag] = React.useState<{ x: number; y: number } | null>(null)
  const [room, setRoom] = React.useState(false)
  // The place the reader last gave it with a drop, a tuck or a press on the handle.
  const [given, setGiven] = React.useState<string | null>(null)

  const commit = React.useCallback(
    (next: FloatingBallValue) => {
      setGiven(placeOf(next))
      setValueState(next)
      onValueChange?.(next)
    },
    [onValueChange]
  )

  // Only whether there is room for the ball is measured. Where it rests is in the area's own units,
  // so that it stands there in the frame that gives the area another size, and nothing renders.
  React.useLayoutEffect(() => {
    const area = areaRef.current
    if (hideBelow == null || !area || typeof ResizeObserver === "undefined") return
    const measure = (width: number) => setRoom(Math.round(width) >= hideBelow)
    const hasNativeRO = String(ResizeObserver).includes("[native code]")
    if (!hasNativeRO) measure(area.clientWidth)
    const observer = new ResizeObserver((entries) => measure(entries?.[0]?.contentRect?.width ?? area.clientWidth))
    observer.observe(area)
    return () => observer.disconnect()
  }, [hideBelow])

  // It travels only where the reader sends it. When its area changes size, or its owner gives it
  // another value (tucked because the area is too narrow for it), it is there in the same frame,
  // so a page that is still being laid out never sets it sliding.
  const place = drag ? null : placeOf(value)
  const [stands, setStands] = React.useState(place)
  if (drag && stands !== null) setStands(null)
  const moving = place !== null && place !== stands && place === given
  if (place !== null && place !== stands && !moving) {
    setStands(place)
    setGiven(null)
  }
  React.useEffect(() => {
    if (!moving) return
    let current = true
    // By the next frame its transitions have begun, or there is nothing to travel.
    const frame = requestAnimationFrame(async () => {
      const running = ballRef.current?.getAnimations?.() ?? []
      await Promise.allSettled(running.map((animation) => animation.finished))
      if (!current) return
      setStands(place)
      setGiven(null)
    })
    return () => {
      current = false
      cancelAnimationFrame(frame)
    }
  }, [moving, place])

  // Without a limit it needs no width: it is there in the first frame.
  const shown = hideBelow == null || room
  // Whole inside the area at every width: the usual inset where it fits, else centred between the
  // minimum insets, never past an edge. In a translate, 100% is the ball's own box.
  const inset = `clamp(${MIN_INSET}px, (100cqw - 100%) / 2, ${INSET}px)`
  const left = value.side === "left" ? inset : `max(${inset}, 100cqw - 100% - ${inset})`
  // An area too low for the ball and its gaps shares what is left above and below it, down to 8px.
  // 100cqh is the area less the ball: its style sheet pads it by the ball, and hides both there.
  const topFor = (size: string) =>
    `calc(clamp(0px, (100cqh + ${BALL} - ${size}) / 2, ${INSET}px) + ${value.y} * max(0px, 100cqh + ${BALL} - ${INSET * 2}px - ${size}))`
  // Tucked, the ball waits just past its edge, so tucking and restoring slide it in and out.
  const away = value.side === "left" ? `calc(-100% - ${INSET}px)` : `calc(100cqw + ${INSET}px)`
  const position = drag
    ? { x: `${drag.x}px`, y: `${drag.y}px` }
    : { x: value.tucked ? away : left, y: topFor("100%") }

  const context = React.useMemo(
    () => ({ value, commit, areaRef, ballRef, handleRef, tuckable, drag, setDrag }),
    [value, commit, tuckable, drag]
  )

  const tuck = (fromKeyboard: boolean) => {
    commit({ ...value, tucked: true })
    if (fromKeyboard) requestAnimationFrame(() => handleRef.current?.focus())
  }

  // The edge handle fades in as the reader tucks the ball away and out as they bring it back.
  const handleLeaves = usePresence(handleRef, shown && value.tucked)
  const handleShown = shown && (value.tucked || (moving && handleLeaves))
  return (
    <FloatingBallContext.Provider value={context}>
      <div
        ref={areaRef}
        data-slot="floating-ball"
        className={cn("pk-floating-ball pointer-events-none absolute inset-0 z-40 @container-[size] overflow-x-clip", className)}
        {...props}
      >
        {shown && (
          <div
            ref={ballRef}
            data-slot="floating-ball-wrapper"
            data-dragging={drag ? "" : undefined}
            data-moving={moving ? "" : undefined}
            data-tucked={value.tucked ? "" : undefined}
            inert={value.tucked}
            aria-hidden={value.tucked || undefined}
            data-side={value.side}
            className="pk-floating-ball-wrapper group/floating-ball pointer-events-auto absolute top-0 left-0"
            style={{ transform: `translate(${position.x}, ${position.y})` }}
          >
            {children}
            {tuckable && (
              <button
                type="button"
                data-slot="floating-ball-tuck"
                aria-label={t.hideToEdge}
                title={t.hideToEdge}
                onClick={(event) => tuck(event.detail === 0)}
                className="pk-floating-ball-tuck absolute -top-1 flex items-center justify-center group-data-[side=left]/floating-ball:-right-1 group-data-[side=right]/floating-ball:-left-1"
              >
                <XIcon />
              </button>
            )}
          </div>
        )}
        {handleShown && (
          <button
            ref={handleRef}
            inert={!(shown && value.tucked)}
            type="button"
            data-slot="floating-ball-handle"
            data-side={value.side}
            data-moving={moving ? "" : undefined}
            aria-label={showLabel ?? t.showFloatingBall}
            title={showLabel ?? t.showFloatingBall}
            onClick={(event) => {
              commit({ ...value, tucked: false })
              if (event.detail === 0) {
                requestAnimationFrame(() =>
                  ballRef.current?.querySelector<HTMLElement>(".pk-floating-ball-trigger")?.focus()
                )
              }
            }}
            className="pk-floating-ball-handle pointer-events-auto absolute flex items-center justify-center data-[side=left]:left-0 data-[side=right]:right-0"
            style={{ top: topFor(BALL), height: BALL }}
          >
            {value.side === "left" ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </button>
        )}
      </div>
    </FloatingBallContext.Provider>
  )
}

/**
 * The ball: a button with one icon and an accessible name (`aria-label`). A press that moves less
 * than a few pixels is a click; a longer one drags the ball, and the click after it is dropped.
 */
function FloatingBallTrigger({
  className,
  onClick,
  onPointerDown,
  ...props
}: React.ComponentProps<"button">) {
  const { value, commit, areaRef, ballRef, tuckable, setDrag } = useFloatingBall()
  const dragged = React.useRef(false)
  return (
    <button
      type="button"
      data-slot="floating-ball-trigger"
      className={cn(
        "pk-floating-ball-trigger flex touch-none items-center justify-center select-none",
        className
      )}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        const area = areaRef.current
        const ball = ballRef.current
        if (event.defaultPrevented || event.button !== 0 || !area || !ball) return
        const button = event.currentTarget
        button.setPointerCapture(event.pointerId)
        dragged.current = false
        const box = area.getBoundingClientRect()
        const start = ball.getBoundingClientRect()
        const size = start.width
        const grab = { x: event.clientX - start.left, y: event.clientY - start.top }
        const origin = { x: event.clientX, y: event.clientY }
        let last: { x: number; y: number } | null = null
        const move = (e: PointerEvent) => {
          if (!dragged.current && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) return
          dragged.current = true
          last = {
            x: Math.min(box.width - size / 2, Math.max(-size / 2, e.clientX - box.left - grab.x)),
            y: Math.min(box.height - size - INSET, Math.max(INSET, e.clientY - box.top - grab.y)),
          }
          ball.toggleAttribute(
            "data-tuck-zone",
            tuckable && (last.x + size / 2 < TUCK_ZONE || box.width - (last.x + size / 2) < TUCK_ZONE)
          )
          setDrag(last)
        }
        const up = () => {
          button.removeEventListener("pointermove", move)
          button.removeEventListener("pointerup", up)
          button.removeEventListener("pointercancel", up)
          ball.removeAttribute("data-tuck-zone")
          setDrag(null)
          if (!last) return
          const centre = last.x + size / 2
          const side = centre < box.width / 2 ? "left" : "right"
          const span = Math.max(1, box.height - size - INSET * 2)
          const y = Math.min(1, Math.max(0, (last.y - INSET) / span))
          const tucked = tuckable && (centre < TUCK_ZONE || box.width - centre < TUCK_ZONE)
          commit({ side, y, tucked: tucked || value.tucked })
        }
        button.addEventListener("pointermove", move)
        button.addEventListener("pointerup", up)
        button.addEventListener("pointercancel", up)
      }}
      onClick={(event) => {
        if (dragged.current) {
          dragged.current = false
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
      {...props}
    />
  )
}

export { FloatingBall, FloatingBallTrigger, type FloatingBallValue }

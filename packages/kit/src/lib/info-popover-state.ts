/** The InfoPopover's hover, pin and dismiss rules, as a pure reducer the tests can drive. */

/** How long a hover-opened panel outlives the pointer leaving it, in ms. */
export const INFO_POPOVER_CLOSE_GRACE = 200

export interface InfoPopoverState {
  /** The panel is showing. */
  open: boolean
  /** Held by a click, a key or a press inside the panel: leaving does not close it. */
  pinned: boolean
  /** The change waiting on a timer: the hover's open delay, the leave's grace, or none. */
  pending: "open" | "close" | null
}

export type InfoPopoverEvent =
  | { kind: "enter"; part: "trigger" | "panel"; pointerType: string }
  | { kind: "leave"; pointerType: string }
  /** A press inside the open panel. */
  | { kind: "press" }
  /** The "?" was activated: a click, a tap, or Enter or Space. */
  | { kind: "toggle" }
  /** The pending timer ran out. */
  | { kind: "elapsed" }
  /** An outside click, Esc, a scroll or a resize. */
  | { kind: "dismiss" }

export const INFO_POPOVER_CLOSED: InfoPopoverState = { open: false, pinned: false, pending: null }
const PINNED: InfoPopoverState = { open: true, pinned: true, pending: null }

/** Only a mouse hovers; a touch or a pen raises enter and leave around a tap. */
const hovers = (pointerType: string) => pointerType === "mouse"

export function reduceInfoPopover(state: InfoPopoverState, event: InfoPopoverEvent): InfoPopoverState {
  switch (event.kind) {
    case "enter":
      if (!hovers(event.pointerType)) return state
      if (state.open) return state.pending === "close" ? { ...state, pending: null } : state
      return event.part === "trigger" && state.pending !== "open" ? { ...state, pending: "open" } : state
    case "leave":
      if (!hovers(event.pointerType)) return state
      if (!state.open) return state.pending === "open" ? { ...state, pending: null } : state
      return state.pinned ? state : { ...state, pending: "close" }
    case "press":
      return state.open ? PINNED : state
    case "toggle":
      return state.open && state.pinned ? INFO_POPOVER_CLOSED : PINNED
    case "elapsed":
      if (state.pending === "open") return { open: true, pinned: false, pending: null }
      if (state.pending === "close") return INFO_POPOVER_CLOSED
      return state
    case "dismiss":
      return INFO_POPOVER_CLOSED
  }
}

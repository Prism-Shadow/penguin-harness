"use client"

import * as React from "react"
import { initialFocusOutsideFooter } from "./focus"

// What a page draws over the window goes with that page. Dialogs, menus and hints hang in the
// document's body, outside the page's own box, so hiding the box leaves them where they are. A host
// that keeps its pages in memory gives each of them a `PageOverlays` and says where the page is.
// Every overlay of the kit below the provider then hangs in that page's layer, which is hidden and
// shown with the page. What asks for work in itself (a dialog, a sheet, a drawer, a floating panel, a
// lightbox) stays open for when the page comes back, with its words and its caret, and holds neither
// the scroll nor the keyboard meanwhile. What hangs on a control (a menu, a popover, a list, a hint)
// closes. Without a provider nothing of this applies, except that a menu of the window itself, such as
// a sidebar's, closes too as any page is left: its keys would run entries over the next page.
//
// These comments are not doc comments: the kit's declarations have a limit, and only `PageOverlays`
// and its provider are public.

// `here`: on screen, and at work. `left`: still drawn while the next page gets ready, but it takes no
// key and no press. `away`: out of sight.
type PagePlace = "here" | "left" | "away"

type Caret = {
  field: HTMLElement
  start: number | null
  end: number | null
  direction: "forward" | "backward" | "none" | null
  range: Range | null
}

/** Where the caret stands in `field`: a text box keeps it by offsets, editable text by a range. */
function caretIn(field: HTMLElement): Caret {
  const text = field as HTMLInputElement
  const selection = field.isContentEditable ? getSelection() : null
  const inside = !!selection?.rangeCount && field.contains(selection.anchorNode)
  return {
    field,
    start: text.selectionStart ?? null,
    end: text.selectionEnd ?? null,
    direction: text.selectionDirection ?? null,
    range: inside ? selection.getRangeAt(0).cloneRange() : null,
  }
}

function putCaret({ field, start, end, direction, range }: Caret): void {
  field.focus({ preventScroll: true })
  // A field may choose all of its text when it gets the focus.
  if (start !== null) (field as HTMLInputElement).setSelectionRange(start, end, direction ?? "none")
  if (!range) return
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

// What closes as a page is left, and hangs in none.
const ofWindow = new Set<() => void>()
const WINDOWS = '[role="dialog"][data-open], [role="alertdialog"][data-open]'
const MENUS = '[role="menu"], [role="listbox"], [data-slot="popover-content"]'

export class PageOverlays {
  place: PagePlace = "here"
  #layer: HTMLElement | null = null
  readonly #followers = new Set<() => void>()
  // What had the keyboard in the page's overlays, the last one last, and where it stood in each as the
  // page was left. More than one: a menu open in a dialog closes meanwhile, and its entry is gone.
  #fields: HTMLElement[] = []
  #carets: Caret[] = []
  // The keyboard was in one of them when the page was left.
  #heldFocus = false

  // The layer, as the element of a ref: an overlay reads it as it opens, so a page that opens none
  // has none. An empty one goes to the end of the body first: what opens last is drawn last.
  get current(): HTMLElement {
    if (!this.#layer) {
      this.#layer = document.createElement("div")
      this.#layer.addEventListener("focusin", ({ target }) => {
        const field = target as HTMLElement
        this.#fields = [...this.#fields.filter((other) => other !== field && other.isConnected), field].slice(-9)
      })
      this.#mark(this.#layer)
    }
    if (!this.#layer.hasChildNodes()) document.body.append(this.#layer)
    return this.#layer
  }

  // Whether the page has anything open.
  get isEmpty(): boolean {
    return !this.#layer?.hasChildNodes()
  }

  // What closes with a page that is left now. Whoever asks for the next page before this one hears of it
  // notes it then: a menu opened in between is about the next page.
  static ofWindow(): readonly (() => void)[] {
    return [...ofWindow]
  }

  // Says where the page is now, in the frame in which the page itself comes or goes. `closing`: what of
  // the window closes as it is left. Nothing, for a page that has not been on screen yet: nobody left it.
  move(place: PagePlace, closing = PageOverlays.ofWindow()): void {
    const from = this.place
    if (place === from) return
    this.place = place
    if (this.#layer) {
      const holder = document.activeElement
      if (from === "here") {
        this.#heldFocus = this.#layer.contains(holder)
        this.#carets = this.#fields.filter((field) => field.isConnected).map(caretIn)
      }
      if (place !== "here" && holder instanceof HTMLElement && this.#layer.contains(holder)) holder.blur()
      this.#mark(this.#layer)
    }
    for (const follow of [...this.#followers]) follow()
    if (from === "here") for (const close of closing) if (ofWindow.has(close)) close()
  }

  // Whether it knows where the keyboard was in what is open.
  get hasCaret(): boolean {
    return this.#carets.length > 0
  }

  follow(onMove: () => void): () => void {
    this.#followers.add(onMove)
    return () => void this.#followers.delete(onMove)
  }

  // Hands the keyboard back to where it was in them; `always` also if it was elsewhere by then. With
  // nothing left of where it was, what is open on top has it, as if it had just opened.
  takeBack(always: boolean): void {
    if (this.place !== "here" || !(always || this.#heldFocus)) return
    const caret = this.#carets.findLast(({ field }) => field.isConnected && !field.closest("[data-closed]"))
    if (caret) putCaret(caret)
    if (!always || this.#layer?.contains(document.activeElement)) return
    const open = [...(this.#layer?.querySelectorAll<HTMLElement>(WINDOWS) ?? [])].at(-1) ?? null
    const first = initialFocusOutsideFooter(open)
    ;(first === true ? open : first)?.focus({ preventScroll: true })
  }

  // They stand as they stood: what is drawn anew would play its entrance once more.
  finishEntrances(): void {
    for (const animation of this.#layer?.getAnimations?.({ subtree: true }) ?? [])
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
  }

  // The page is closed.
  end(): void {
    this.place = "away"
    this.#layer?.remove()
    this.#layer = null
    this.#fields = this.#carets = []
  }

  #mark(layer: HTMLElement): void {
    layer.dataset.overlays = this.place
    layer.toggleAttribute("inert", this.place !== "here")
    layer.style.display = this.place === "away" ? "none" : ""
  }
}

const PageContext = React.createContext<PageOverlays | null>(null)
/** In a page's overlay: what opens there hangs in that overlay, and goes with it. `closing` as it does. */
const InOverlay = React.createContext<"open" | "closing" | null>(null)
type FocusProps = { initialFocus?: unknown; finalFocus?: unknown }
/** What the popup of a dialog is told about the focus once its page was left. */
type Told = FocusProps & { opener?: () => HTMLElement | boolean }
const FocusContext = React.createContext<Told>({})
/** Out of sight it hands the focus to nobody. */
const NO_RETURN: FocusProps = { finalFocus: false }
/** One that was open before takes up its caret again, not its first field. */
const NO_FOCUS: FocusProps = { initialFocus: false, finalFocus: false }

// Whether the page around the caller is not on screen, or on its way out, when asked.
export function usePageLeft(): () => boolean {
  const page = React.useContext(PageContext)
  return React.useCallback(() => !!page && page.place !== "here", [page])
}

// The same for a menu, which may also be the window's own and have closed as a page was left.
export function useMenuLeft(): () => boolean {
  const isPageLeft = usePageLeft()
  const closing = React.useContext(ClosingContext)
  return React.useCallback(() => isPageLeft() || !!closing?.left.current, [isPageLeft, closing])
}

// `null` for overlays of no page, as where no provider is.
export function PageOverlaysProvider({ value, children }: { value: PageOverlays | null; children?: React.ReactNode }) {
  return <PageContext.Provider value={value}>{children}</PageContext.Provider>
}

// The parts of Base UI are generic: each wrapper is typed as the part it wraps, and names here only
// the props it touches.
type Changes = { reason?: string; isCanceled?: boolean; cancel(): void; allowPropagation(): void }
type RootProps = {
  open?: boolean
  defaultOpen?: boolean
  modal?: unknown
  actionsRef?: React.RefObject<{ close(): void } | null>
  onOpenChange?: (open: boolean, details: Changes) => void
  onOpenChangeComplete?: (open: boolean) => void
}
type Part<P> = React.ComponentType<P>

/** Whether the overlay is open, told by what its root is given and what it reports. */
function useIsOpen({ open, defaultOpen = false }: RootProps): React.RefObject<boolean> {
  const own = React.useRef(defaultOpen)
  if (open !== undefined) own.current = open
  return own
}

// Runs `close` when the page around the caller is left, if `isOpen`: for a dialog or a sheet that
// hangs on a control, as a menu does. One of no page closes as any page is left.
export function useCloseWithPage(isOpen: () => boolean, close: () => void): void {
  const page = React.useContext(PageContext)
  const latest = React.useRef({ isOpen, close })
  latest.current = { isOpen, close }
  React.useLayoutEffect(() => {
    const leave = () => {
      if (page?.place !== "here" && latest.current.isOpen()) latest.current.close()
    }
    if (page) return page.follow(leave)
    ofWindow.add(leave)
    return () => void ofWindow.delete(leave)
  }, [page])
}

// What the popup below closes with its page: a closed menu costs its page nothing. `left`: it has.
type Closing = {
  root: React.RefObject<{ close(): void } | null>
  isOpen: React.RefObject<boolean>
  left: React.RefObject<boolean>
}
const ClosingContext = React.createContext<Closing | null>(null)

function ClosesWithPage({ root, isOpen, left, children }: React.PropsWithChildren<Closing>) {
  const [closing, setClosing] = React.useState(false)
  // It is open anew: one that its owner opens tells its root nothing.
  React.useInsertionEffect(() => void (left.current = false), [left])
  useCloseWithPage(
    () => isOpen.current,
    () => {
      left.current = true
      // A page's layer has given it up already.
      const at = document.activeElement
      if (at instanceof HTMLElement && at.closest(MENUS)) at.blur()
      setClosing(true)
      root.current?.close()
    }
  )
  return (
    <InOverlay.Provider value={closing ? "closing" : "open"}>
      <ClosingContext.Provider value={null}>{children}</ClosingContext.Provider>
    </InOverlay.Provider>
  )
}

// The popup of what closes with its page: then its button doesn't get the focus back. The next page has it.
export function closingPopupOfPage<T>(popup: T): T {
  const Popup = popup as Part<FocusProps>
  function ClosingPopup(props: FocusProps) {
    const closing = React.useContext(InOverlay) === "closing"
    return <Popup {...props} {...(closing && NO_RETURN)} />
  }
  return ClosingPopup as T
}

// The root of what closes with its page: a menu, a popover, a list, a hint.
export function closesWithPage<T>(root: T): T {
  const Root = root as Part<RootProps>
  function Closes(props: RootProps) {
    const own = React.useRef<{ close(): void } | null>(null)
    const isOpen = useIsOpen(props)
    const actions = props.actionsRef ?? own
    const left = React.useRef(false)
    const closing = React.useMemo(() => ({ root: actions, isOpen, left }), [actions, isOpen])
    return (
      <ClosingContext.Provider value={closing}>
        <Root
          {...props}
          actionsRef={actions}
          onOpenChange={(open, details) => {
            if (open) left.current = false
            props.onOpenChange?.(open, details)
            if (props.open === undefined && !details.isCanceled) isOpen.current = open
          }}
        />
      </ClosingContext.Provider>
    )
  }
  return Closes as T
}

// What Escape takes back in a dialog before the dialog itself, the innermost last.
type EscapeSteps = (() => void)[]
export const StepsContext = React.createContext<React.RefObject<EscapeSteps> | null>(null)

// The root of what stays with its page: a dialog, a sheet, a drawer, a panel.
export function staysWithPage<T>(root: T): T {
  const Root = root as Part<RootProps>
  function StaysWithPage({ page, ...props }: RootProps & { page: PageOverlays }) {
    const isOpen = useIsOpen(props)
    const modal = props.modal !== false
    // Where the page is, for one that is open: a closed one takes no part, and renders nothing new.
    // It asks for a render only when that changed: any other ask in a commit has React run the late
    // effects of the page that arrives in the same frame, also where the state stays as it is.
    const [place, setPlace] = React.useState<PagePlace>("here")
    const known = React.useRef(place)
    const follow = React.useCallback(() => {
      const now = isOpen.current || known.current !== "here" ? page.place : "here"
      if (now === known.current) return
      known.current = now
      setPlace(now)
    }, [isOpen, page])
    // It was open as the page was left, not opened since.
    const kept = React.useRef(false)
    React.useLayoutEffect(
      () =>
        page.follow(() => {
          kept.current = isOpen.current
          follow()
        }),
      [isOpen, page, follow]
    )
    React.useLayoutEffect(follow)
    // Out of sight its effects end, which gives back the scroll, the keyboard and Escape. Its popup
    // hears about the focus first, and until it is back at work.
    const [focus, setFocus] = React.useState<Told>({})
    const told = React.useRef(focus)
    told.current = focus
    // What had the focus as it opened, which it goes back to. The popup itself only knows what had it
    // when the page came back.
    const opener = React.useRef<Element | null>(null)
    React.useLayoutEffect(() => {
      if (!isOpen.current) opener.current = null
      else if (page.place === "here") opener.current ??= document.activeElement
    })
    React.useLayoutEffect(() => {
      if (place !== "here") {
        if (told.current.finalFocus !== false)
          setFocus(kept.current && page.hasCaret ? NO_FOCUS : NO_RETURN)
        return
      }
      if (told.current.finalFocus !== false) return
      // After the popup's own effects are back.
      queueMicrotask(() => {
        page.finishEntrances()
        if (told.current === NO_FOCUS && isOpen.current) page.takeBack(modal)
        setWaking(3)
      })
    }, [place, isOpen, page, modal])
    // A store's change is lost on a tree that is hidden, and the popup is taken out of its root's store
    // and put back while it is: the root finds it in its next render and passes it on in the one after,
    // which starts the focus trap again. Then the popup may think of the focus itself.
    const [waking, setWaking] = React.useState(0)
    React.useLayoutEffect(() => {
      if (!waking) return
      if (waking > 1) return setWaking(waking - 1)
      queueMicrotask(() => {
        setWaking(0)
        const { current: from } = opener
        const back = () => {
          const at = document.activeElement
          // What has taken the focus since keeps it.
          if (at !== document.body && !page.current.contains(at)) return false
          return from instanceof HTMLElement && from.isConnected ? from : true
        }
        if (page.place === "here") setFocus(kept.current ? { opener: back } : {})
      })
    }, [waking, page])
    // A hidden tree doesn't hear its own store, and would come back as it went, or halfway through its
    // exit. Unless it was open and still is it starts again, and is open, or gone, from the first frame
    // on.
    const hidden = place === "away" && focus.finalFocus === false
    const [went, setWent] = React.useState<boolean | null>(null)
    const [round, setRound] = React.useState(0)
    if (hidden !== (went !== null)) {
      setWent(hidden ? isOpen.current : null)
      if (!hidden && !(went && isOpen.current)) setRound(round + 1)
    }
    const { onOpenChangeComplete } = props
    const toldOf = React.useRef(0)
    React.useLayoutEffect(() => {
      if (toldOf.current === round) return
      toldOf.current = round
      if (!isOpen.current) onOpenChangeComplete?.(false)
    }, [round, isOpen, onOpenChangeComplete])
    return (
      <FocusContext.Provider value={focus}>
        <React.Activity mode={hidden ? "hidden" : "visible"}>
          <Root
            key={round}
            {...props}
            onOpenChange={(open, details) => {
              // A key or a press that comes while the page is left is meant for the next one.
              if (page.place !== "here" && details.reason !== "imperative-action") {
                details.cancel()
                details.allowPropagation()
                return
              }
              props.onOpenChange?.(open, details)
              if (props.open === undefined && !details.isCanceled) isOpen.current = open
            }}
          />
        </React.Activity>
      </FocusContext.Provider>
    )
  }
  function Stays({ onOpenChange, ...props }: RootProps) {
    const page = React.useContext(PageContext)
    const steps = React.useRef<EscapeSteps>([])
    const change: RootProps["onOpenChange"] = (open, details) => {
      const step = steps.current.at(-1)
      if (open || details.reason !== "escape-key" || !step) return onOpenChange?.(open, details)
      details.cancel()
      step()
    }
    return (
      <StepsContext.Provider value={steps}>
        {page ? <StaysWithPage {...props} onOpenChange={change} page={page} /> : <Root {...props} onOpenChange={change} />}
      </StepsContext.Provider>
    )
  }
  return Stays as T
}

// The popup of what stays with its page.
export function popupOfPage<T>(popup: T): T {
  const Popup = popup as Part<FocusProps>
  function PopupOfPage(props: FocusProps) {
    const { opener, ...focus } = React.useContext(FocusContext)
    return <Popup {...props} {...focus} {...(opener && !("finalFocus" in props) && { finalFocus: opener })} />
  }
  return PopupOfPage as T
}

// The portal of any overlay: in a page it hangs in the page's layer, instead of in the body.
export function portalOfPage<T>(portal: T): T {
  type Props = { container?: unknown; children?: React.ReactNode }
  const Portal = portal as Part<Props>
  function PortalOfPage({ children, ...props }: Props) {
    const page = React.useContext(PageContext)
    const inOverlay = React.useContext(InOverlay)
    const closing = React.useContext(ClosingContext)
    if (!page && !closing) return <Portal {...props}>{children}</Portal>
    return (
      <Portal {...props} container={props.container ?? (inOverlay || !page ? undefined : page)}>
        {closing ? (
          <ClosesWithPage {...closing}>{children}</ClosesWithPage>
        ) : (
          <InOverlay.Provider value="open">{children}</InOverlay.Provider>
        )}
      </Portal>
    )
  }
  return PortalOfPage as T
}

"use client"

import * as React from "react"
import { ArrowUpIcon, CheckIcon, FileTextIcon, Loader2Icon, MicIcon, PaperclipIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react"
import { useScrollFade } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { laneTiming, prefersReducedMotion, usePresence } from "../lib/presence"
import { cn } from "../lib/utils"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "./attachment"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "./input-group"
import { useKitStrings } from "./kit-provider"
import { PopupAnchorProvider } from "./popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select"

/** A file staged in the composer. `url` is an object URL for images, revoked when it leaves. */
type PromptInputFile = {
  id: string
  file: File
  url?: string
}

/** What `PromptInput` hands its `onSubmit`: the text and the staged files. */
type PromptInputMessage = {
  text: string
  files: File[]
}

/** AI SDK `useChat` statuses, so `status={status}` passes straight through. */
type PromptInputStatus = "ready" | "submitted" | "streaming" | "error"

type PromptInputContextValue = {
  files: PromptInputFile[]
  addFiles: (files: FileList | File[]) => void
  removeFile: (id: string) => void
  clearFiles: () => void
  openFileDialog: () => void
  hasText: boolean
  setHasText: (value: boolean) => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  controlledText: React.RefObject<boolean>
}

const PromptInputContext = React.createContext<PromptInputContextValue | null>(null)

/** The composer's surface (the rounded InputGroup): the footprint of its toolbar's popups on a phone. */
const PromptInputSurfaceContext = React.createContext<React.RefObject<HTMLDivElement | null> | null>(null)

const PromptInputStackContext = React.createContext<{ collapsed: boolean; animate: boolean } | null>(null)

/** The room the open composer takes over the bar, set on the dock's room (`PromptInputDock`). */
const RISE = "--prompt-input-rise"

/*
 * The collapse changes the layout once and draws the way there with transforms and opacity alone,
 * so no frame lays anything out and a busy page cannot hold it up. The card stands on its bottom
 * edge: the "+", the model label and send stay put; its top edge, the text and what stands over it
 * (the pills, a dock's notices and fill) glide from where they were drawn to where the new layout
 * has them. The card's surface travels as a top half of its own (`prompt-input-surface`, see the
 * recipe). Opening takes the theme pack's layout lane (spatial.default in the stock theme),
 * folding its exit lane (spatial.fast). Measured as drawn, so turning back mid-flight starts from
 * the current frame. The first render, a restored state (`animate` false) and reduced motion
 * change at once. `data-moved` lets what folds away fade (CSS) only in a change that moved.
 *
 * In a dock the composer also says how far it rises over its bar (`--prompt-input-rise`), measured
 * while it is empty: the dock keeps that room at the end of the scroller, so opening and folding
 * change nothing outside the dock.
 */
function useCollapseMotion(
  formRef: React.RefObject<HTMLFormElement | null>,
  group: React.RefObject<HTMLDivElement | null>,
  textRef: React.RefObject<HTMLTextAreaElement | null>,
  collapsed: boolean,
  animate: boolean
) {
  const running = React.useRef<Animation[]>([])
  const painted = React.useRef(false)
  // The stack's two heights, as last seen while the composer was empty.
  const heights = React.useRef<number[]>([])

  const parts = React.useCallback(() => {
    const form = formRef.current!
    const stack = form.closest<HTMLElement>('[data-slot="prompt-input-stack"]')
    const dock = form.closest<HTMLElement>('[data-slot="prompt-input-dock"]')
    const room = dock?.closest<HTMLElement>("[data-prompt-input-room]")
    const mark = (on: boolean) => {
      form.toggleAttribute("data-collapsed", on)
      for (const el of [stack, dock]) el?.toggleAttribute("data-resting", on)
      room?.setAttribute("data-prompt-input-room", on ? "resting" : "open")
    }
    const empty = () => !textRef.current?.value && !form.querySelector('[data-slot="prompt-input-header"]:not(:empty)')
    const seen = (now: number, other: number) => {
      heights.current = [now, other]
      // Written on a change alone: everything in the room inherits it, so writing it restyles all.
      const rise = `${Math.abs(now - other)}px`
      if (room && room.style.getPropertyValue(RISE) !== rise) room.style.setProperty(RISE, rise)
    }
    return { form, stack, dock, room, mark, empty, seen }
  }, [formRef, textRef])

  React.useLayoutEffect(() => {
    const { form, stack, dock, room, mark, empty, seen } = parts()
    const box = group.current!
    const text = textRef.current
    const moves =
      painted.current && animate && stack && text && box.getClientRects().length > 0 &&
      getComputedStyle(form).visibility === "visible" && !prefersReducedMotion(form)
    painted.current = true
    if (form.hasAttribute("data-collapsed") === collapsed) return
    const surface = box.querySelector<HTMLElement>(".pk-prompt-input-surface")
    // What stands over the card, in the stack and in the dock around it, and the scroller's button.
    const over: Element[] = []
    if (moves) {
      for (let el: Element = form; el !== (dock ?? stack); el = el.parentElement!)
        for (let s = el.previousElementSibling; s; s = s.previousElementSibling) over.push(s)
      over.push(...(room?.querySelectorAll(".pk-message-scroller-button") ?? []))
    }
    // Offsets from the card's bottom edge: its top edge, the first line inside its insets, the rest.
    const at = () => {
      const b = box.getBoundingClientRect()
      const r = text!.getBoundingClientRect()
      const cs = getComputedStyle(text!)
      const drawn = parseFloat(getComputedStyle(surface!, "::before").translate.split(" ")[1] ?? "") || 0
      return [
        [0, drawn - b.height],
        [r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) - b.left, r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop) - b.bottom],
        ...over.map((el) => [0, el.getBoundingClientRect().top - b.bottom]),
      ] as [number, number][]
    }
    const from = moves ? at() : []
    const before = room ? stack!.getBoundingClientRect().height : 0
    for (const a of running.current) a.cancel()
    running.current = []
    mark(collapsed)
    stack?.toggleAttribute("data-moved", !!moves)
    form.toggleAttribute("data-moving", !!moves)
    if (room && before && empty()) seen(stack!.getBoundingClientRect().height, before)
    if (!moves) return
    const to = at()
    const timing = collapsed ? laneTiming(form, "exit", "spatial-fast") : laneTiming(form, "layout", "spatial-default")
    const glide = (el: Element, i: number, pseudoElement?: string) =>
      el.animate({ translate: [`${from[i]![0] - to[i]![0]}px ${from[i]![1] - to[i]![1]}px`, "0px 0px"] }, { ...timing, pseudoElement })
    surface!.style.setProperty("--travel", `${Math.abs(from[0]![1] - to[0]![1])}px`)
    const card = glide(surface!, 0, "::before")
    card.onfinish = () => form.removeAttribute("data-moving")
    running.current = [card, glide(text!, 1), ...over.map((el, i) => glide(el, i + 2))]
    // `animate` is read when `collapsed` changes: it says how that change is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, group, parts, textRef])

  React.useLayoutEffect(() => {
    const { form, stack, room, mark, empty, seen } = parts()
    if (!stack || !room || typeof ResizeObserver === "undefined") return
    const height = () => stack.getBoundingClientRect().height
    // Both layouts, read in one task before anything is painted.
    const measure = () => {
      if (!empty() || form.hasAttribute("data-moving") || !height()) return
      const now = form.hasAttribute("data-collapsed")
      stack.removeAttribute("data-moved")
      const own = height()
      mark(!now)
      const other = height()
      mark(now)
      seen(own, other)
    }
    measure()
    // Another text size or theme pack: neither of the two heights known.
    const observer = new ResizeObserver(() => {
      const now = height()
      if (!heights.current.some((h) => Math.abs(h - now) < 0.5)) measure()
    })
    observer.observe(stack)
    return () => {
      observer.disconnect()
      room.style.removeProperty(RISE)
    }
  }, [parts])
}

/** The composer's state, for a part of your own: the staged files and the file dialog. */
function usePromptInput() {
  const context = React.useContext(PromptInputContext)
  if (!context) {
    throw new Error("usePromptInput must be used within a PromptInput.")
  }
  return context
}

function fileId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
}

function matchesAccept(file: File, accept: string | undefined) {
  if (!accept) return true
  return accept.split(",").some((raw) => {
    const rule = raw.trim().toLowerCase()
    if (!rule) return false
    if (rule.startsWith(".")) return file.name.toLowerCase().endsWith(rule)
    if (rule.endsWith("/*")) return file.type.toLowerCase().startsWith(rule.slice(0, -1))
    return file.type.toLowerCase() === rule
  })
}

/**
 * The composer: a form around an InputGroup. It owns the staged files (the file dialog, paste
 * and drop) and calls `onSubmit` with `{ text, files }` when Enter or the submit button sends.
 * An uncontrolled textarea and the files are cleared once `onSubmit` returns (or its promise
 * resolves); a controlled textarea is the caller's to clear.
 */
function PromptInput({
  className,
  children,
  onSubmit,
  accept,
  multiple = true,
  maxFiles,
  onFilesRejected,
  defaultFiles,
  globalDrop = false,
  variant = "filled",
  ref,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  /**
   * `filled` (the default): a soft filled field, its toolbar controls outlined pills. `raised`:
   * a card lifted off the page (the card fill, Fluent shadow-4, shadow-8 while the text has
   * focus, the soft edge), its toolbar controls quiet ghost buttons; the card of a
   * `PromptInputStack`.
   */
  variant?: "filled" | "raised"
  /**
   * Stage files dropped anywhere on the page, not only on the composer (AI SDK Elements'
   * prop). A drop that another drop zone already handled (`preventDefault`) is left alone.
   */
  globalDrop?: boolean
  /** Files staged when the composer mounts (a restored draft). */
  defaultFiles?: File[]
  onSubmit?: (
    message: PromptInputMessage,
    event: React.FormEvent<HTMLFormElement>
  ) => void | Promise<void>
  /** The file types the dialog, paste and drop accept, as in `<input accept>`. */
  accept?: string
  multiple?: boolean
  maxFiles?: number
  /** Files that were dropped or pasted but not staged (wrong type, past `maxFiles`). */
  onFilesRejected?: (files: File[]) => void
}) {
  const [files, setFiles] = React.useState<PromptInputFile[]>(() =>
    (defaultFiles ?? []).map((file) => ({
      id: fileId(),
      file,
      url: file.type.startsWith("image/") && typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined,
    }))
  )
  const [hasText, setHasText] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null)
  const controlledText = React.useRef(false)
  const filesRef = React.useRef(files)
  filesRef.current = files

  // Object URLs go with the composer. The check waits a tick, so StrictMode's rehearsal unmount
  // does not revoke the thumbnails of a composer that is still on screen.
  const mounted = React.useRef(false)
  React.useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      setTimeout(() => {
        if (mounted.current) return
        for (const f of filesRef.current) if (f.url) URL.revokeObjectURL(f.url)
      })
    }
  }, [])

  const addFiles = React.useCallback(
    (incoming: FileList | File[]) => {
      const list = Array.from(incoming)
      const accepted: PromptInputFile[] = []
      const rejected: File[] = []
      const room = maxFiles === undefined ? Infinity : maxFiles - filesRef.current.length
      for (const file of list) {
        if (!matchesAccept(file, accept) || accepted.length >= room || (!multiple && accepted.length > 0)) {
          rejected.push(file)
          continue
        }
        accepted.push({
          id: fileId(),
          file,
          url: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
        })
      }
      if (accepted.length) {
        setFiles((current) => {
          if (multiple) return [...current, ...accepted]
          for (const f of current) if (f.url) URL.revokeObjectURL(f.url)
          return accepted.slice(0, 1)
        })
      }
      if (rejected.length) onFilesRejected?.(rejected)
    },
    [accept, maxFiles, multiple, onFilesRejected]
  )

  const removeFile = React.useCallback((id: string) => {
    setFiles((current) => {
      const gone = current.find((f) => f.id === id)
      if (gone?.url) URL.revokeObjectURL(gone.url)
      return current.filter((f) => f.id !== id)
    })
  }, [])

  const clearFiles = React.useCallback(() => {
    setFiles((current) => {
      for (const f of current) if (f.url) URL.revokeObjectURL(f.url)
      return []
    })
  }, [])

  const openFileDialog = React.useCallback(() => fileInputRef.current?.click(), [])

  React.useEffect(() => {
    if (!globalDrop) return
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files")
    const onDragOver = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault()
    }
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented || !carriesFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer?.files.length) addFiles(event.dataTransfer.files)
    }
    document.addEventListener("dragover", onDragOver)
    document.addEventListener("drop", onDrop)
    return () => {
      document.removeEventListener("dragover", onDragOver)
      document.removeEventListener("drop", onDrop)
    }
  }, [globalDrop, addFiles])

  const surfaceRef = React.useRef<HTMLDivElement>(null)
  const formRef = React.useRef<HTMLFormElement>(null)
  const composedFormRef = useComposedRefs(ref, formRef)
  const stack = React.useContext(PromptInputStackContext)
  // `data-collapsed` is set by the motion hook, not rendered: it measures the old layout first.
  useCollapseMotion(formRef, surfaceRef, textareaRef, !!stack?.collapsed, stack?.animate !== false)
  const context = React.useMemo<PromptInputContextValue>(
    () => ({
      files,
      addFiles,
      removeFile,
      clearFiles,
      openFileDialog,
      hasText,
      setHasText,
      textareaRef,
      controlledText,
    }),
    [files, addFiles, removeFile, clearFiles, openFileDialog, hasText]
  )

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = textareaRef.current?.value ?? ""
    const staged = filesRef.current
    if (!text.trim() && staged.length === 0) return
    const result = onSubmit?.({ text, files: staged.map((f) => f.file) }, event)
    if (result && typeof (result as Promise<void>).then === "function") await result
    if (!controlledText.current && textareaRef.current) {
      textareaRef.current.value = ""
      textareaRef.current.style.removeProperty("height")
      setHasText(false)
    }
    clearFiles()
  }

  function hasFiles(event: React.DragEvent) {
    return Array.from(event.dataTransfer.types).includes("Files")
  }

  return (
    <PromptInputContext.Provider value={context}>
      <PromptInputSurfaceContext.Provider value={surfaceRef}>
      <form
        ref={composedFormRef}
        data-slot="prompt-input"
        data-variant={variant}
        data-dragging={dragging || undefined}
        className={cn("pk-prompt-input w-full min-w-0", className)}
        onSubmit={handleSubmit}
        onDragOver={(event) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
          setDragging(false)
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          setDragging(false)
          addFiles(event.dataTransfer.files)
        }}
        {...props}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files)
            event.target.value = ""
          }}
        />
        <InputGroup ref={surfaceRef} data-slot="prompt-input-group" className="pk-prompt-input-group">
          {children}
          {stack && <span aria-hidden="true" className="pk-prompt-input-surface" />}
        </InputGroup>
      </form>
      </PromptInputSurfaceContext.Provider>
    </PromptInputContext.Provider>
  )
}

/** Where the message goes over a raised card; `collapsed` rests it as one low bar. */
function PromptInputStack({
  collapsed = false,
  animate = true,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  collapsed?: boolean
  animate?: boolean
}) {
  const value = React.useMemo(() => ({ collapsed, animate }), [collapsed, animate])
  return (
    <PromptInputStackContext.Provider value={value}>
      <div
        data-slot="prompt-input-stack"
        className={cn("pk-prompt-input-stack relative flex w-full min-w-0 flex-col", className)}
        {...props}
      />
    </PromptInputStackContext.Provider>
  )
}

/**
 * The foot of a page that scrolls, with the composer on it: a `PromptInputStack` (`collapsed` or
 * open) and whatever stands over it. The open composer stands over the scroller's end instead of
 * pushing it up, so opening and folding move nothing on the page. Give the column that holds the
 * scroller and the dock `data-prompt-input-room`; a message scroller in it keeps the room free at
 * its end by itself, a scroller of your own pads its end by `--prompt-input-rise`.
 */
function PromptInputDock({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="prompt-input-dock" className={cn("pk-prompt-input-dock relative", className)} {...props}>
      <div aria-hidden="true" data-slot="prompt-input-dock-fill" className="pk-prompt-input-dock-fill absolute inset-0 bg-background" />
      {children}
    </div>
  )
}

/** The capsules over the card: where the message goes, and what it depends on; folds away while collapsed. */
function PromptInputPills({ className, ref, children, ...props }: React.ComponentProps<"div">) {
  const fadeRef = useScrollFade<HTMLDivElement>("x")
  const composedRef = useComposedRefs(ref, fadeRef)
  return (
    <div data-slot="prompt-input-pills-frame" className="pk-prompt-input-pills-frame min-w-0 pb-1">
      <div
        ref={composedRef}
        data-slot="prompt-input-pills"
        className={cn(
          "pk-prompt-input-pills -mx-1 flex min-w-0 items-center gap-1.5 overflow-x-auto p-1 scrollbar-none scroll-fade-x",
          className
        )}
        {...props}
      >
        {children}
      </div>
    </div>
  )
}

/** Toolbar controls that fold away while collapsed. */
function PromptInputExtras({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-extras"
      className={cn("pk-prompt-input-extras flex min-w-0 items-center gap-2", className)}
      {...props}
    />
  )
}

/** The band above the text: staged files, chips. It takes no room while it has nothing in it. */
function PromptInputHeader({
  className,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupAddon>, "align">) {
  return (
    <InputGroupAddon
      align="block-start"
      data-slot="prompt-input-header"
      className={cn("pk-prompt-input-header min-w-0 flex-wrap empty:hidden", className)}
      {...props}
    />
  )
}

/**
 * A plain wrapper for the text body, as in AI SDK Elements. It takes no box (`display:
 * contents`), so the textarea inside lays out as a direct part of the composer.
 */
function PromptInputBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="prompt-input-body" className={cn("pk-prompt-input-body contents", className)} {...props} />
}

const supportsFieldSizing =
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")

/**
 * The text body. It grows with what is typed up to about six lines, then scrolls. Enter sends,
 * Shift+Enter adds a line, and Enter that confirms an IME composition (Chinese, Japanese) does
 * neither.
 */
function PromptInputTextarea({
  className,
  onChange,
  onKeyDown,
  onPaste,
  name = "message",
  ref,
  ...props
}: React.ComponentProps<typeof InputGroupTextarea>) {
  const t = useKitStrings()
  const context = usePromptInput()
  const { setHasText, textareaRef, controlledText, addFiles } = context
  controlledText.current = props.value !== undefined
  const localRef = React.useRef<HTMLTextAreaElement | null>(null)
  const composedRef = useComposedRefs(ref, localRef, textareaRef)

  const resize = React.useCallback(() => {
    const el = localRef.current
    if (!el || supportsFieldSizing) return
    el.style.height = "auto"
    // scrollHeight leaves out the borders, and the text's top inset is a border (see the recipe).
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
  }, [])

  React.useLayoutEffect(() => {
    if (props.value !== undefined) setHasText(String(props.value).trim().length > 0)
    else if (localRef.current) setHasText(localRef.current.value.trim().length > 0)
    resize()
  }, [props.value, setHasText, resize])

  return (
    <InputGroupTextarea
      ref={composedRef}
      name={name}
      data-slot="prompt-input-textarea"
      aria-label={props["aria-labelledby"] || props.id ? undefined : t.message}
      rows={1}
      // Its own height counts: as a growing flex item (the group's own textarea) one set on it, or
      // a caller's cap on a long draft, would be ignored.
      className={cn("pk-prompt-input-textarea field-sizing-content flex-none", className)}
      onChange={(event) => {
        onChange?.(event)
        if (props.value === undefined) setHasText(event.currentTarget.value.trim().length > 0)
        resize()
      }}
      onPaste={(event) => {
        onPaste?.(event)
        if (event.defaultPrevented) return
        const pasted = Array.from(event.clipboardData.files)
        if (pasted.length) {
          event.preventDefault()
          addFiles(pasted)
        }
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key !== "Enter" || event.shiftKey) return
        // keyCode 229 is Safari's Enter that confirms a composition; isComposing covers the rest.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        event.preventDefault()
        const form = event.currentTarget.form
        const submit = form?.querySelector<HTMLButtonElement>('[data-slot="prompt-input-submit"]')
        if (submit?.disabled || submit?.type === "button") return
        form?.requestSubmit()
      }}
      {...props}
    />
  )
}

/**
 * The toolbar under the text: tools at the start, the submit button at the end. On a phone (below
 * `sm`) every popup its controls open (the + menu, a select, the model picker, the context card, a
 * popover of your own) takes the composer's footprint: above it, as wide as it, on its edges
 * (PopupAnchorProvider).
 */
function PromptInputFooter({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupAddon>, "align">) {
  const surface = React.useContext(PromptInputSurfaceContext)
  const addon = (
    <InputGroupAddon
      align="block-end"
      data-slot="prompt-input-footer"
      className={cn("pk-prompt-input-footer min-w-0 justify-between", className)}
      {...props}
    >
      {children}
    </InputGroupAddon>
  )
  return surface ? <PopupAnchorProvider anchor={surface}>{addon}</PopupAnchorProvider> : addon
}

/**
 * The footer's leading cluster. On a narrow composer it scrolls sideways, so the controls after
 * it (model, submit) always stay on screen.
 */
function PromptInputTools({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-tools"
      className={cn(
        "pk-prompt-input-tools flex min-w-0 flex-1 items-center overflow-x-auto scrollbar-none",
        className
      )}
      {...props}
    />
  )
}

/** A toolbar button: icon-only (`icon-sm`) when its only child is an icon, else `sm`. */
function PromptInputButton({
  variant = "ghost",
  size,
  className,
  ...props
}: React.ComponentProps<typeof InputGroupButton>) {
  const resolved = size ?? (React.Children.count(props.children) > 1 ? "sm" : "icon-sm")
  return (
    <InputGroupButton
      data-slot="prompt-input-button"
      variant={variant}
      size={resolved}
      className={cn("pk-prompt-input-button shrink-0", className)}
      {...props}
    />
  )
}

/**
 * The send button. It sends while `status` is `ready` or `error`, and is greyed while there is
 * nothing to send. While `submitted` or `streaming` with an `onStop`, it is the stop button and
 * is never disabled: a run can always be stopped.
 */
function PromptInputSubmit({
  status = "ready",
  onStop,
  variant = "default",
  size = "icon-sm",
  className,
  children,
  disabled,
  onClick,
  ...props
}: React.ComponentProps<typeof InputGroupButton> & {
  status?: PromptInputStatus
  onStop?: () => void
}) {
  const t = useKitStrings()
  const { hasText, files } = usePromptInput()
  const busy = status === "submitted" || status === "streaming"
  const stops = busy && onStop !== undefined
  // The first state (enabled once the box's starting text is read) is drawn at once: nothing
  // animates on load. Later changes fade as usual.
  const [settled, setSettled] = React.useState(false)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const label = stops ? t.stop : t.send
  const icon =
    status === "submitted" ? (
      <Loader2Icon className="animate-spin" />
    ) : status === "streaming" ? (
      <SquareIcon className="fill-current" />
    ) : (
      <ArrowUpIcon />
    )
  return (
    <InputGroupButton
      data-slot="prompt-input-submit"
      data-status={status}
      data-initial={settled ? undefined : ""}
      variant={variant}
      size={size}
      aria-label={label}
      {...props}
      type={stops ? "button" : "submit"}
      disabled={stops ? false : (disabled ?? (busy || (!hasText && files.length === 0)))}
      onClick={(event) => {
        onClick?.(event)
        if (stops && !event.defaultPrevented) onStop?.()
      }}
      className={cn("pk-prompt-input-submit shrink-0", className)}
    >
      {children ?? icon}
    </InputGroupButton>
  )
}

/** The staged files, one `PromptInputAttachment` each, or what the render function returns. */
function PromptInputAttachments({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof AttachmentGroup>, "children"> & {
  children?: (file: PromptInputFile) => React.ReactNode
}) {
  const { files: current } = usePromptInput()
  // Sending clears the staged files: the row closes on its height and fades, still showing them,
  // instead of vanishing (and the first file staged opens it the same way).
  const presenceRef = React.useRef<HTMLDivElement>(null)
  const mounted = usePresence(presenceRef, current.length > 0, { height: true })
  const last = React.useRef(current)
  if (current.length > 0) last.current = current
  const files = current.length > 0 ? current : last.current
  if (!mounted) return null
  return (
    <AttachmentGroup
      ref={presenceRef}
      data-slot="prompt-input-attachments"
      className={cn("pk-prompt-input-attachments -mt-1 w-full", className)}
      {...props}
    >
      {files.map((file) => (
        <React.Fragment key={file.id}>
          {children ? children(file) : <PromptInputAttachment data={file} />}
        </React.Fragment>
      ))}
    </AttachmentGroup>
  )
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** One staged file: an image thumbnail or a file icon, its name and size, and a remove button. */
function PromptInputAttachment({
  data,
  className,
  ...props
}: React.ComponentProps<typeof Attachment> & { data: PromptInputFile }) {
  const t = useKitStrings()
  const { removeFile } = usePromptInput()
  return (
    <Attachment
      data-slot="prompt-input-attachment"
      size="sm"
      className={cn("pk-prompt-input-attachment max-w-60", className)}
      {...props}
    >
      <AttachmentMedia variant={data.url ? "image" : "icon"}>
        {data.url ? <img src={data.url} alt="" /> : <FileTextIcon />}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{data.file.name}</AttachmentTitle>
        <AttachmentDescription>{formatBytes(data.file.size)}</AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction aria-label={t.removeItem.replace("{label}", () => data.file.name)} onClick={() => removeFile(data.id)}>
          <XIcon />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}

/** A menu off the toolbar (attach, add context). Wraps `DropdownMenu`. */
function PromptInputActionMenu(props: React.ComponentProps<typeof DropdownMenu>) {
  return <DropdownMenu {...props} />
}

function PromptInputActionMenuTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof PromptInputButton>) {
  const t = useKitStrings()
  return (
    <DropdownMenuTrigger
      render={
        <PromptInputButton
          {...props}
          data-slot="prompt-input-action-menu-trigger"
          aria-label={props["aria-label"] ?? t.addAttachments}
          className={className}
        />
      }
    >
      {children ?? <PlusIcon />}
    </DropdownMenuTrigger>
  )
}

function PromptInputActionMenuContent({
  align = "start",
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return <DropdownMenuContent data-slot="prompt-input-action-menu-content" align={align} {...props} />
}

function PromptInputActionMenuItem(props: React.ComponentProps<typeof DropdownMenuItem>) {
  return <DropdownMenuItem data-slot="prompt-input-action-menu-item" {...props} />
}

/** The menu item that opens the file dialog. */
function PromptInputActionAddAttachments({
  children,
  onClick,
  ...props
}: React.ComponentProps<typeof DropdownMenuItem>) {
  const t = useKitStrings()
  const { openFileDialog } = usePromptInput()
  return (
    <DropdownMenuItem
      data-slot="prompt-input-action-add-attachments"
      onClick={(event) => {
        onClick?.(event)
        openFileDialog()
      }}
      {...props}
    >
      {children ?? (
        <>
          <PaperclipIcon />
          {t.addAttachments}
        </>
      )}
    </DropdownMenuItem>
  )
}

/** A select in the toolbar (a mode, a model). The kit's Select, with a quiet toolbar trigger. */
const PromptInputSelect: typeof Select = Select

function PromptInputSelectTrigger({
  size = "sm",
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  const localRef = React.useRef<HTMLButtonElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const el = localRef.current
    if (!el) return
    el.toggleAttribute(
      "data-has-icon-value",
      el.querySelector(':scope > svg + [data-slot="prompt-input-select-value"]') !== null,
    )
  }, [children])
  return (
    <SelectTrigger
      ref={composedRef}
      data-slot="prompt-input-select-trigger"
      size={size}
      className={cn("pk-prompt-input-select-trigger shrink-0", className)}
      {...props}
    >
      {children}
    </SelectTrigger>
  )
}

function PromptInputSelectContent(props: React.ComponentProps<typeof SelectContent>) {
  return <SelectContent data-slot="prompt-input-select-content" {...props} />
}

function PromptInputSelectItem(props: React.ComponentProps<typeof SelectItem>) {
  return <SelectItem data-slot="prompt-input-select-item" {...props} />
}

function PromptInputSelectValue(props: React.ComponentProps<typeof SelectValue>) {
  return <SelectValue data-slot="prompt-input-select-value" {...props} />
}

type PromptInputSpeechStatus = "idle" | "recording" | "waiting"

/**
 * The dictation button, one square that keeps its place for a whole dictation: the microphone
 * at rest, a check while it records (a press finishes), a spinner while the microphone opens or
 * the recording is transcribed. Waiting keeps focus but takes no press. AI SDK Elements' button
 * runs the browser's speech recognition itself; this one only shows `status`, so the recording
 * and the transcription stay the app's.
 */
function PromptInputSpeechButton({
  status = "idle",
  variant,
  size = "icon-sm",
  className,
  onClick,
  disabled,
  children,
  ...props
}: React.ComponentProps<typeof InputGroupButton> & { status?: PromptInputSpeechStatus }) {
  const t = useKitStrings()
  const waiting = status === "waiting"
  const label = status === "recording" ? t.finishRecording : waiting ? t.transcribing : t.dictate
  return (
    <InputGroupButton
      data-slot="prompt-input-speech-button"
      data-status={status}
      variant={variant ?? (status === "recording" ? "secondary" : "ghost")}
      size={size}
      aria-label={label}
      {...props}
      aria-busy={waiting || undefined}
      aria-disabled={waiting || undefined}
      disabled={status === "idle" ? disabled : false}
      onClick={(event) => {
        if (waiting) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
      className={cn("pk-prompt-input-speech-button shrink-0", className)}
    >
      {children ??
        (status === "recording" ? (
          <CheckIcon />
        ) : waiting ? (
          <Loader2Icon className="animate-spin" />
        ) : (
          <MicIcon />
        ))}
    </InputGroupButton>
  )
}

/**
 * The recording readout: the elapsed time, then one bar per recent level (0–100). It is a
 * `meter` whose value text says what the bars show; under reduced motion the words replace the
 * bars. Without `available` (no level can be read) it says it is recording instead of drawing a
 * flat meter that would read as a dead microphone.
 */
function PromptInputMicrophoneMeter({
  levels,
  seconds,
  available = true,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  levels: number[]
  seconds?: number
  available?: boolean
}) {
  const t = useKitStrings()
  const current = levels.at(-1) ?? 0
  const valueText = current > 0 ? t.soundDetected : t.quiet
  return (
    <span
      data-slot="prompt-input-microphone-meter"
      className={cn("pk-prompt-input-microphone-meter inline-flex min-w-0 shrink-0 items-center", className)}
      {...props}
    >
      {seconds !== undefined && (
        <span aria-hidden="true" className="pk-prompt-input-microphone-meter-time tabular-nums">
          {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}
        </span>
      )}
      {available ? (
        <span
          role="meter"
          aria-label={t.microphoneLevel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={current}
          aria-valuetext={valueText}
          className="pk-prompt-input-microphone-meter-bars flex items-center"
        >
          <span className="pk-prompt-input-microphone-meter-text hidden motion-reduce:inline">{valueText}</span>
          {levels.map((value, index) => (
            <span
              key={index}
              aria-hidden="true"
              className="pk-prompt-input-microphone-meter-bar motion-reduce:hidden"
              style={{ height: `${Math.max(12, Math.min(100, value))}%` }}
            />
          ))}
        </span>
      ) : (
        <span className="pk-prompt-input-microphone-meter-text truncate">{t.recording}</span>
      )}
    </span>
  )
}

export {
  PromptInput,
  PromptInputDock,
  PromptInputStack,
  PromptInputPills,
  PromptInputExtras,
  PromptInputHeader,
  PromptInputBody,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputTools,
  PromptInputButton,
  PromptInputSubmit,
  PromptInputAttachments,
  PromptInputAttachment,
  PromptInputActionMenu,
  PromptInputActionMenuTrigger,
  PromptInputActionMenuContent,
  PromptInputActionMenuItem,
  PromptInputActionAddAttachments,
  PromptInputSelect,
  PromptInputSelectTrigger,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectValue,
  PromptInputSpeechButton,
  PromptInputMicrophoneMeter,
  usePromptInput,
  type PromptInputFile,
  type PromptInputMessage,
  type PromptInputStatus,
  type PromptInputSpeechStatus,
}

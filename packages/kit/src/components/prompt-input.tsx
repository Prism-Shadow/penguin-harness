"use client"

import * as React from "react"
import {
  ArrowUpIcon,
  CheckIcon,
  FileTextIcon,
  Loader2Icon,
  Maximize2Icon,
  MicIcon,
  Minimize2Icon,
  PaperclipIcon,
  PlusIcon,
  SquareIcon,
  XIcon,
} from "lucide-react"
import { useComposedRefs } from "../lib/text"
import { usePresence } from "../lib/presence"
import { useDetailsFit, usePromptInputLayout } from "../lib/prompt-input-layout"
import { useReturnToText } from "../lib/return-to-text"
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
import { CoveredPane } from "./covered-pane"
import { useKitStrings } from "./kit-provider"
import { PopupAnchorProvider } from "./popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select"
import { TooltipContent } from "./tooltip"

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
  /** Whether a file is of a type the composer takes. */
  accepts: (file: File) => boolean
  /** Stages the files the composer accepts; answers whether it took any. */
  addFiles: (files: FileList | File[]) => boolean
  removeFile: (id: string) => void
  clearFiles: () => void
  openFileDialog: () => void
  hasText: boolean
  setHasText: (value: boolean) => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  controlledText: React.RefObject<boolean>
  /** The hints the text shows while it is empty, longest first. */
  hints: React.RefObject<readonly string[]>
  /** Lays the box out again for text the page set or a person typed. */
  layOut: () => void
  expanded: boolean
  setExpanded: (expanded: boolean) => void
}

const PromptInputContext = React.createContext<PromptInputContextValue | null>(null)

/** The composer's surface (the rounded InputGroup): the footprint of its toolbar's popups on a phone. */
const PromptInputSurfaceContext = React.createContext<React.RefObject<HTMLDivElement | null> | null>(null)

/** The row under the box, for its hints. */
const PromptInputDetailsContext = React.createContext<React.RefObject<HTMLDivElement | null> | null>(null)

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
 * The composer: a form around an InputGroup. It owns the staged files and calls `onSubmit` with
 * `{ text, files }`. An uncontrolled textarea and the files are cleared once `onSubmit` returns (or
 * its promise resolves); a controlled textarea is the caller's to clear.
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
  defaultHasText = false,
  globalDrop = false,
  variant = "filled",
  inline = false,
  expanded: expandedProp,
  defaultExpanded = false,
  onExpandedChange,
  onKeyDown,
  ref,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  /**
   * `filled` (the default): a soft filled field, its toolbar controls outlined pills. `raised`:
   * a card for a conversation, flat until its text has focus, its toolbar controls ghost buttons.
   */
  variant?: "filled" | "raised"
  /**
   * One low line while the text fits one. Text that no longer fits, a line break or anything in a
   * `PromptInputHeader` gives the text the whole width and the controls a row under it.
   */
  inline?: boolean
  /**
   * The box fills its room for long writing: the column marked `data-prompt-input-room`, or most
   * of the window without one. Escape and sending go back.
   */
  expanded?: boolean
  defaultExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  /**
   * Stage files dropped anywhere on the page, but not a drop another zone has handled.
   */
  globalDrop?: boolean
  /** Files staged when the composer mounts (a restored draft). */
  defaultFiles?: File[]
  /**
   * The composer mounts with text in it (a restored draft): Send can be pressed from the first
   * frame, without a second render.
   */
  defaultHasText?: boolean
  /** Return or resolve `false` to keep the text and the files, such as when it was not sent. */
  onSubmit?: (
    message: PromptInputMessage,
    event: React.FormEvent<HTMLFormElement>
  ) => void | boolean | Promise<void | boolean>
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
  const [hasText, setHasText] = React.useState(defaultHasText)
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

  const accepts = React.useCallback((file: File) => matchesAccept(file, accept), [accept])
  const addFiles = React.useCallback(
    (incoming: FileList | File[]) => {
      const list = Array.from(incoming)
      const accepted: PromptInputFile[] = []
      const rejected: File[] = []
      const room = maxFiles === undefined ? Infinity : maxFiles - filesRef.current.length
      for (const file of list) {
        if (!accepts(file) || accepted.length >= room || (!multiple && accepted.length > 0)) {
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
      return accepted.length > 0
    },
    [accepts, maxFiles, multiple, onFilesRejected]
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
  const hints = React.useRef<readonly string[]>([])
  const [innerExpanded, setInnerExpanded] = React.useState(defaultExpanded)
  const expanded = expandedProp ?? innerExpanded
  const setExpanded = React.useCallback(
    (next: boolean) => {
      if (expandedProp === undefined) setInnerExpanded(next)
      onExpandedChange?.(next)
    },
    [expandedProp, onExpandedChange]
  )
  // `data-inline` and `data-expanded` are set by the layout, not rendered: it reads where things
  // are drawn first.
  const layOut = usePromptInputLayout(formRef, surfaceRef, textareaRef, { inline, expanded, hints })
  useReturnToText(formRef)
  const context = React.useMemo<PromptInputContextValue>(
    () => ({
      files,
      accepts,
      addFiles,
      removeFile,
      clearFiles,
      openFileDialog,
      hasText,
      setHasText,
      textareaRef,
      controlledText,
      hints,
      layOut,
      expanded,
      setExpanded,
    }),
    [files, accepts, addFiles, removeFile, clearFiles, openFileDialog, hasText, layOut, expanded, setExpanded]
  )

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = textareaRef.current?.value ?? ""
    const staged = filesRef.current
    if (!text.trim() && staged.length === 0) return
    const result = onSubmit?.({ text, files: staged.map((f) => f.file) }, event)
    const sent = result instanceof Object ? await result : result
    if (sent === false) return
    if (!controlledText.current && textareaRef.current) {
      textareaRef.current.value = ""
      textareaRef.current.style.removeProperty("height")
      setHasText(false)
    }
    clearFiles()
    if (expanded) setExpanded(false)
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
        onKeyDown={(event) => {
          onKeyDown?.(event)
          // An open menu or list takes Escape first, and an Escape that ends a composition is its own.
          if (event.key !== "Escape" || !expanded || event.defaultPrevented || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          setExpanded(false)
        }}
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
        <InputGroup ref={surfaceRef} data-slot="prompt-input-group" className="pk-prompt-input-group h-auto">
          {children}
          {inline && <span aria-hidden="true" className="pk-prompt-input-surface" />}
        </InputGroup>
      </form>
      </PromptInputSurfaceContext.Provider>
    </PromptInputContext.Provider>
  )
}

/**
 * The foot of a page that scrolls, with the composer on it; the page is read right down to the box.
 * Mark the column that holds both `data-prompt-input-room`: an expanded box fills it. It keeps 12px
 * under the box, and clear of a phone's home indicator.
 */
function PromptInputDock({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="prompt-input-dock" className={cn("pk-prompt-input-dock shrink-0", className)} {...props}>
      <div className="min-w-0 flex-1">{children}</div>
      {/* As wide as the scrollbar the scroller above reserves. Reserving it on the dock itself would
          take an overflow, which cuts the box's top edge while it travels. */}
      <span aria-hidden="true" className="h-0 overflow-y-auto scrollbar-thin scrollbar-gutter-stable" />
    </div>
  )
}

/**
 * The quiet row under the box: where the message goes and what answers it, `ms-auto` on the first of
 * the row's far end. As it narrows, words marked `data-leave="1"`, `"2"`, … go one after another,
 * an item marked `data-shorten` may be cut from its step on, and `data-come` shows from its step on.
 */
function PromptInputDetails({ className, ref, ...props }: React.ComponentProps<"div">) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, localRef)
  useDetailsFit(localRef)
  useReturnToText(localRef)
  return (
    <PromptInputDetailsContext.Provider value={localRef}>
      <div
        ref={composedRef}
        data-slot="prompt-input-details"
        className={cn("pk-prompt-input-details w-full min-w-0 items-center", className)}
        {...props}
      />
    </PromptInputDetailsContext.Provider>
  )
}

const HINT_GAP = 4

/**
 * The way from an item of the row, `item` high and centred in it, up over the message box; 0 where
 * the box leaves no room for the hint, or is expanded and ends too far up.
 */
function overBox(row: HTMLElement | null | undefined, item: number, hint: number) {
  const dock = row?.closest("[data-slot=prompt-input-dock]")
  const box = dock?.querySelector("[data-slot=prompt-input-group]")?.getBoundingClientRect()
  if (!row || !box || dock?.hasAttribute("data-expanded") || box.top < hint + 2 * HINT_GAP) return 0
  const at = row.getBoundingClientRect()
  return Math.max(0, at.top + (at.height - item) / 2 - box.top + HINT_GAP)
}

/** The tooltip of an item in the row: under it, or above the box where there is no room. */
function PromptInputDetailsHint({ className, ...props }: React.ComponentProps<typeof TooltipContent>) {
  const row = React.useContext(PromptInputDetailsContext)
  return (
    <TooltipContent
      side="bottom"
      // Under the item it uses the item's own padding. Above, it leaves what is being written free.
      sideOffset={({ side, anchor, positioner }) =>
        side === "bottom" ? -5 : overBox(row?.current, anchor.height, positioner.height)
      }
      // The row ends close to the window's foot, and the hint has the room down to it.
      collisionPadding={{ top: 0, bottom: 0, left: 8, right: 8 }}
      // Never beside the item: a name as wide as the window would then lie over the row.
      collisionAvoidance={{ side: "flip", fallbackAxisSide: "none" }}
      className={cn("max-w-(--available-width) py-0.5 [&>.pk-tooltip-arrow]:hidden", className)}
      {...props}
    />
  )
}

/** Makes the box fill its room for long writing, and puts it back. The caret stays in the text. */
function PromptInputExpand({
  variant = "ghost",
  size = "icon-sm",
  className,
  onClick,
  onMouseDown,
  children,
  ...props
}: React.ComponentProps<typeof InputGroupButton>) {
  const t = useKitStrings()
  const { expanded, setExpanded, textareaRef } = usePromptInput()
  return (
    <InputGroupButton
      data-slot="prompt-input-expand"
      variant={variant}
      size={size}
      aria-label={expanded ? t.collapseInput : t.expandInput}
      className={cn("pk-prompt-input-expand shrink-0", className)}
      onMouseDown={(event) => {
        onMouseDown?.(event)
        event.preventDefault()
      }}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        setExpanded(!expanded)
        textareaRef.current?.focus()
      }}
      {...props}
    >
      {children ?? (expanded ? <Minimize2Icon /> : <Maximize2Icon />)}
    </InputGroupButton>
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

/** The wrapper for the text. A raised box clips by it while it grows. */
function PromptInputBody({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="prompt-input-body" className={cn("pk-prompt-input-body", className)} {...props}>
      <div>{children}</div>
    </div>
  )
}

const supportsFieldSizing =
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")

/**
 * The text body. It grows up to about six lines, then scrolls. Enter sends (or the Enter `sends`
 * says), Shift+Enter adds a line, and Enter that confirms an IME composition does neither.
 */
function PromptInputTextarea({
  className,
  onChange,
  onKeyDown,
  onPaste,
  name = "message",
  hints,
  sends,
  ref,
  ...props
}: React.ComponentProps<typeof InputGroupTextarea> & {
  /** Placeholders, longest first: the first that fits its line whole is shown, or none. */
  hints?: readonly string[]
  /** Whether this Enter sends, where people choose the key. Any other Enter adds a line. */
  sends?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => boolean
}) {
  const t = useKitStrings()
  const context = usePromptInput()
  const { setHasText, textareaRef, controlledText, accepts, addFiles, layOut } = context
  controlledText.current = props.value !== undefined
  context.hints.current = hints ?? []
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
      placeholder={hints?.[0]}
      rows={1}
      // Its own height counts: as a growing flex item (the group's own textarea) one set on it, or
      // a caller's cap on a long draft, would be ignored.
      className={cn("pk-prompt-input-textarea field-sizing-content flex-none", className)}
      onChange={(event) => {
        onChange?.(event)
        if (props.value === undefined) {
          setHasText(event.currentTarget.value.trim().length > 0)
          layOut()
        }
        resize()
      }}
      onPaste={(event) => {
        onPaste?.(event)
        if (event.defaultPrevented) return
        // Files this composer takes stand for the paste. Beside text, ones it does not take are
        // no loss and no matter to report: cells copied in a spreadsheet bring their picture along.
        const pasted = Array.from(event.clipboardData.files)
        if (!pasted.some(accepts) && event.clipboardData.getData("text/plain")) return
        if (pasted.length && addFiles(pasted)) event.preventDefault()
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key !== "Enter" || event.shiftKey) return
        // keyCode 229 is Safari's Enter that confirms a composition; isComposing covers the rest.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (sends && !sends(event)) return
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
 * `sm`) every popup its controls open stands above the composer and is as wide (PopupAnchorProvider).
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
 * The footer's leading cluster. On a narrow composer it scrolls sideways.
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
 * The send button. It sends while `status` is `ready` or `error`, greyed while there is nothing to
 * send. While `submitted` or `streaming` with an `onStop`, it is the stop button, never disabled.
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
      className={cn("pk-prompt-input-submit shrink-0 disabled:opacity-100", className)}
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
      showNewest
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
  if (bytes < 1000) return `${bytes} B`
  if (Math.round(bytes / 1024) < 1000) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** One staged file: a thumbnail or a file icon, its name and size, and a remove button. */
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

/** A select in the toolbar (a mode, a model). */
const PromptInputSelect: typeof Select = Select

function PromptInputSelectTrigger({
  size = "sm",
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger
      data-slot="prompt-input-select-trigger"
      size={size}
      className={cn("pk-prompt-input-select-trigger shrink-0", className)}
      {...props}
    />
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
 * The dictation button: the microphone at rest, a check while it records (a press finishes), a
 * spinner while the microphone opens or the recording is transcribed, when it takes no press. It only
 * shows `status`: the recording and the transcription are the app's.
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
 * The recording readout: the elapsed time, then one bar per recent level (0–100). Under reduced
 * motion, and without `available` (no level can be read), words stand in place of the bars.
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

/**
 * What stands in the composer's place while it takes no input: a question to answer, a machine that
 * is away. The composer inside stays mounted with what was typed. Goes around the PromptInput.
 */
function PromptInputCover(props: Omit<React.ComponentProps<typeof CoveredPane>, "variant" | "coverClassName">) {
  return <CoveredPane variant="fit" coverClassName="rounded-3xl bg-muted px-4 py-3" {...props} />
}

export {
  PromptInput,
  PromptInputCover,
  PromptInputDock,
  PromptInputDetails,
  PromptInputDetailsHint,
  PromptInputExpand,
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

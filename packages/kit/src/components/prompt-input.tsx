"use client"

import * as React from "react"
import { ArrowUpIcon, CheckIcon, FileTextIcon, Loader2Icon, MicIcon, PaperclipIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react"
import { useComposedRefs } from "../lib/text"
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
  ref,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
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
      <form
        ref={ref}
        data-slot="prompt-input"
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
        <InputGroup data-slot="prompt-input-group" className="pk-prompt-input-group">
          {children}
        </InputGroup>
      </form>
    </PromptInputContext.Provider>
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
  const context = usePromptInput()
  const { setHasText, textareaRef, controlledText, addFiles } = context
  controlledText.current = props.value !== undefined
  const localRef = React.useRef<HTMLTextAreaElement | null>(null)
  const composedRef = useComposedRefs(ref, localRef, textareaRef)

  const resize = React.useCallback(() => {
    const el = localRef.current
    if (!el || supportsFieldSizing) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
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
      rows={1}
      className={cn("pk-prompt-input-textarea field-sizing-content", className)}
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

/** The toolbar under the text: tools at the start, the submit button at the end. */
function PromptInputFooter({
  className,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupAddon>, "align">) {
  return (
    <InputGroupAddon
      align="block-end"
      data-slot="prompt-input-footer"
      className={cn("pk-prompt-input-footer min-w-0 justify-between", className)}
      {...props}
    />
  )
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
      {...props}
      data-slot="prompt-input-submit"
      data-status={status}
      data-initial={settled ? undefined : ""}
      type={stops ? "button" : "submit"}
      variant="default"
      size="icon-sm"
      aria-label={props["aria-label"] ?? label}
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
  const { files } = usePromptInput()
  if (files.length === 0) return null
  return (
    <AttachmentGroup
      data-slot="prompt-input-attachments"
      className={cn("pk-prompt-input-attachments w-full", className)}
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
        <AttachmentAction aria-label={`${t.remove} ${data.file.name}`} onClick={() => removeFile(data.id)}>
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

type PromptInputRecordStatus = "idle" | "recording" | "waiting"

/**
 * The dictation button, one square that keeps its place for a whole dictation: the microphone
 * at rest, a check while it records (a press finishes), a spinner while the microphone opens or
 * the recording is transcribed. Waiting keeps focus but takes no press.
 */
function PromptInputRecordButton({
  status = "idle",
  className,
  onClick,
  disabled,
  children,
  ...props
}: React.ComponentProps<typeof InputGroupButton> & { status?: PromptInputRecordStatus }) {
  const t = useKitStrings()
  const waiting = status === "waiting"
  const label = status === "recording" ? t.finishRecording : waiting ? t.transcribing : t.dictate
  return (
    <InputGroupButton
      {...props}
      data-slot="prompt-input-record-button"
      data-status={status}
      variant={status === "recording" ? "secondary" : "ghost"}
      size="icon-sm"
      aria-label={props["aria-label"] ?? label}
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
      className={cn("pk-prompt-input-record-button shrink-0", className)}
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
  PromptInputHeader,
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
  PromptInputRecordButton,
  PromptInputMicrophoneMeter,
  usePromptInput,
  type PromptInputFile,
  type PromptInputMessage,
  type PromptInputStatus,
  type PromptInputRecordStatus,
}

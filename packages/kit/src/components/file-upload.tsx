"use client"

import * as React from "react"
import { useRender } from "@base-ui/react/use-render"
import { mergeProps } from "@base-ui/react/merge-props"
import { UploadIcon } from "lucide-react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"

type FileRejectReason = "type" | "size" | "count"

interface FileUploadContextValue {
  files: File[]
  dragging: boolean
  disabled: boolean
  multiple: boolean
  open: () => void
  remove: (file: File) => void
  clear: () => void
  inputId: string
}

const FileUploadContext = React.createContext<FileUploadContextValue | null>(null)

/** The files a FileUpload holds and its actions, for a list or a button drawn by the caller. */
function useFileUpload() {
  const ctx = React.useContext(FileUploadContext)
  if (!ctx) throw new Error("useFileUpload must be used inside <FileUpload>")
  return ctx
}

/** Whether `file` matches an `accept` string (`"image/*,.pdf"`). */
function acceptsFile(accept: string | undefined, file: File) {
  if (!accept) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return accept
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule.startsWith(".")) return name.endsWith(rule)
      if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1))
      return type === rule
    })
}

/**
 * Picks files by browsing or by dropping them anywhere on the root. It holds a hidden file input,
 * checks each file against `accept`, `maxSize` and `maxFiles`, and keeps the accepted ones as its
 * value (`File[]`); refused ones go to `onFileReject` with the reason. Show the files with
 * `Attachment` (read them from `useFileUpload()` or from your own state).
 *
 * The root is the drop region: put a `FileUploadDropzone` in it for the dashed target, or a
 * `FileUploadOverlay` over a larger region (a chat column, a files panel) that shows only while
 * files are dragged over it.
 */
function FileUpload({
  className,
  value,
  defaultValue,
  onValueChange,
  onFileReject,
  accept,
  multiple = false,
  maxSize,
  maxFiles,
  disabled = false,
  name,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange"> & {
  value?: File[]
  defaultValue?: File[]
  onValueChange?: (files: File[]) => void
  /** Called for each refused file, with why: its type, its size or one too many. */
  onFileReject?: (file: File, reason: FileRejectReason) => void
  /** The file input's `accept`: MIME types, `type/*` and extensions. */
  accept?: string
  multiple?: boolean
  /** Largest file accepted, in bytes. */
  maxSize?: number
  /** Most files held at once (with `multiple`). */
  maxFiles?: number
  disabled?: boolean
  /** The file input's name, for a plain form post. */
  name?: string
}) {
  const [inner, setInner] = React.useState<File[]>(defaultValue ?? [])
  const files = value ?? inner
  const [dragging, setDragging] = React.useState(false)
  const depth = React.useRef(0)
  const input = React.useRef<HTMLInputElement>(null)
  const inputId = React.useId()

  const commit = React.useCallback(
    (next: File[]) => {
      if (value === undefined) setInner(next)
      onValueChange?.(next)
    },
    [value, onValueChange]
  )

  const add = (list: FileList | File[]) => {
    const incoming = Array.from(list)
    const next = multiple ? [...files] : []
    const cap = multiple ? (maxFiles ?? Infinity) : 1
    for (const file of incoming) {
      if (!acceptsFile(accept, file)) onFileReject?.(file, "type")
      else if (maxSize !== undefined && file.size > maxSize) onFileReject?.(file, "size")
      else if (next.length >= cap) onFileReject?.(file, "count")
      else next.push(file)
    }
    if (next.length !== files.length || next.some((f, i) => f !== files[i])) commit(next)
  }

  const ctx: FileUploadContextValue = {
    files,
    dragging,
    disabled,
    multiple,
    inputId,
    open: () => {
      if (!disabled) input.current?.click()
    },
    remove: (file) => commit(files.filter((f) => f !== file)),
    clear: () => commit([]),
  }

  const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes("Files")

  return (
    <FileUploadContext.Provider value={ctx}>
      <div
        data-slot="file-upload"
        data-dragging={dragging || undefined}
        data-disabled={disabled || undefined}
        className={cn("pk-file-upload group/file-upload relative flex min-w-0 flex-col", className)}
        onDragEnter={(event) => {
          if (disabled || !hasFiles(event)) return
          event.preventDefault()
          depth.current += 1
          setDragging(true)
        }}
        onDragOver={(event) => {
          if (disabled || !hasFiles(event)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = "copy"
        }}
        onDragLeave={(event) => {
          if (disabled || !hasFiles(event)) return
          depth.current = Math.max(0, depth.current - 1)
          if (depth.current === 0) setDragging(false)
        }}
        onDrop={(event) => {
          if (disabled || !hasFiles(event)) return
          event.preventDefault()
          depth.current = 0
          setDragging(false)
          add(event.dataTransfer.files)
        }}
        {...props}
      >
        {/* Out of flow in an absolute wrapper, so the hidden input never adds a flex gap or
            escapes into the document's scrollable overflow. */}
        <span className="absolute">
          <input
            ref={input}
            id={inputId}
            type="file"
            name={name}
            accept={accept}
            multiple={multiple}
            disabled={disabled}
            tabIndex={-1}
            aria-hidden
            className="sr-only"
            data-slot="file-upload-input"
            onChange={(event) => {
              if (event.currentTarget.files) add(event.currentTarget.files)
              // Picking the same file again must fire change again.
              event.currentTarget.value = ""
            }}
          />
        </span>
        {children}
      </div>
    </FileUploadContext.Provider>
  )
}

/**
 * The dashed target: press it (or Enter / Space on it) to browse, or drop files on it. Without
 * children it shows an upload icon, "Drop files here" and "or click to browse".
 */
function FileUploadDropzone({
  className,
  children,
  onClick,
  onKeyDown,
  ...props
}: React.ComponentProps<"div">) {
  const t = useKitStrings()
  const { open, dragging, disabled } = useFileUpload()
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      data-slot="file-upload-dropzone"
      data-dragging={dragging || undefined}
      data-disabled={disabled || undefined}
      className={cn(
        "pk-file-upload-dropzone flex min-w-0 flex-col items-center justify-center text-center outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50",
        className
      )}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) open()
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          open()
        }
      }}
      {...props}
    >
      {children ?? (
        <>
          <span className="pk-file-upload-dropzone-icon flex items-center justify-center" aria-hidden>
            <UploadIcon />
          </span>
          <span className="pk-file-upload-dropzone-title">{t.dropFiles}</span>
          <span className="pk-file-upload-dropzone-description">{t.dropFilesDescription}</span>
        </>
      )}
    </div>
  )
}

/** Opens the file browser. A Button by default: `<FileUploadTrigger render={<Button />}>`. */
function FileUploadTrigger({ render, ...props }: useRender.ComponentProps<"button">) {
  const { open, disabled } = useFileUpload()
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: "button",
        disabled,
        onClick: () => open(),
      },
      props
    ),
    state: { slot: "file-upload-trigger" },
  })
}

const fileUploadOverlayVariants = cva(
  "pk-file-upload-overlay pointer-events-none absolute inset-0 z-10 flex rounded-[inherit]",
  {
    variants: {
      variant: {
        veil: "pk-file-upload-overlay-variant-veil items-center justify-center",
        frame: "pk-file-upload-overlay-variant-frame items-end justify-center",
      },
    },
    defaultVariants: { variant: "veil" },
  }
)

/**
 * What a region shows while files are dragged over it, saying what letting go does. `veil` washes
 * the region and centres a dashed card (a chat column: "Attach to message"); `frame` pales it a
 * little inside a dashed line and pins the label at its foot, leaving the rows readable (a files panel: "Upload to src/"). It takes
 * no pointer events and is hidden from assistive tech, so the region needs an upload button of its
 * own. Renders nothing while nothing is dragged, unless `open` says otherwise.
 */
function FileUploadOverlay({
  className,
  variant = "veil",
  open,
  icon,
  title,
  description,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> &
  VariantProps<typeof fileUploadOverlayVariants> & {
    icon?: React.ReactNode
    /** What letting go does; default "Drop files here". */
    title?: React.ReactNode
    /** The veil's line under the title: what is accepted. */
    description?: React.ReactNode
    /** Shows or hides it whatever the drag: a drag you track yourself, with no FileUpload around it. */
    open?: boolean
  }) {
  const t = useKitStrings()
  // A drag tracked by the caller needs no FileUpload around it.
  const dragging = React.useContext(FileUploadContext)?.dragging
  if (!(open ?? dragging)) return null
  return (
    <div
      aria-hidden
      data-slot="file-upload-overlay"
      data-variant={variant}
      className={cn(fileUploadOverlayVariants({ variant }), className)}
      {...props}
    >
      {children ?? (
        <div
          className={cn(
            "pk-file-upload-overlay-card flex max-w-full min-w-0 items-center",
            variant !== "frame" && "flex-col"
          )}
        >
          <span className="pk-file-upload-overlay-icon flex items-center">{icon ?? <UploadIcon />}</span>
          <span className="pk-file-upload-overlay-title min-w-0">{title ?? t.dropFiles}</span>
          {description && variant === "veil" ? (
            <span className="pk-file-upload-overlay-description">{description}</span>
          ) : null}
        </div>
      )}
    </div>
  )
}

export {
  FileUpload,
  FileUploadDropzone,
  FileUploadOverlay,
  FileUploadTrigger,
  acceptsFile,
  fileUploadOverlayVariants,
  useFileUpload,
  type FileRejectReason,
}

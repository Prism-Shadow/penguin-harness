import type * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import {
  DatabaseIcon,
  FileArchiveIcon,
  FileBoxIcon,
  FileBracesIcon,
  FileCodeIcon,
  FileCogIcon,
  FileDiffIcon,
  FileIcon as LucideFileIcon,
  FileImageIcon,
  FileKeyIcon,
  FileLockIcon,
  FileMusicIcon,
  FilePlayIcon,
  FileSpreadsheetIcon,
  FileTerminalIcon,
  FileTextIcon,
  FileTypeIcon,
  FolderIcon,
  FolderOpenIcon,
} from "lucide-react"
import { cn } from "../lib/utils"

/** What a file is, which picks its drawing and, with `variant="color"`, its hue. */
type FileKind =
  | "code"
  | "data"
  | "config"
  | "text"
  | "markdown"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "spreadsheet"
  | "shell"
  | "lock"
  | "key"
  | "font"
  | "diff"
  | "database"
  | "package"
  | "folder"
  | "file"

const KIND_ICON: Record<FileKind, React.ComponentType<React.ComponentProps<"svg">>> = {
  code: FileCodeIcon,
  data: FileBracesIcon,
  config: FileCogIcon,
  text: FileTextIcon,
  markdown: FileTextIcon,
  image: FileImageIcon,
  video: FilePlayIcon,
  audio: FileMusicIcon,
  archive: FileArchiveIcon,
  spreadsheet: FileSpreadsheetIcon,
  shell: FileTerminalIcon,
  lock: FileLockIcon,
  key: FileKeyIcon,
  font: FileTypeIcon,
  diff: FileDiffIcon,
  database: DatabaseIcon,
  package: FileBoxIcon,
  folder: FolderIcon,
  file: LucideFileIcon,
}

const EXTENSIONS: Record<string, FileKind> = {}
const add = (kind: FileKind, exts: string) => exts.split(" ").forEach((e) => (EXTENSIONS[e] = kind))
add("code", "ts tsx js jsx mjs cjs mts cts py rb go rs java kt kts swift c h cc cpp hpp cs php lua dart scala ex exs erl hs ml clj vue svelte astro html htm css scss sass less r jl zig nim sol wasm")
add("data", "json jsonc json5 yaml yml toml xml csv tsv ndjson jsonl graphql gql proto")
add("config", "ini cfg conf env editorconfig properties plist")
add("text", "txt log rtf")
add("markdown", "md mdx markdown rst adoc")
add("image", "png jpg jpeg gif webp avif svg ico bmp tif tiff heic psd fig sketch")
add("video", "mp4 mov webm mkv avi m4v")
add("audio", "mp3 wav flac ogg m4a aac opus")
add("archive", "zip tar gz tgz bz2 xz 7z rar zst dmg iso")
add("spreadsheet", "xls xlsx numbers ods")
add("shell", "sh bash zsh fish ps1 bat cmd")
add("lock", "lock")
add("key", "pem key crt cer p12 pub")
add("font", "ttf otf woff woff2")
add("diff", "diff patch")
add("database", "sql sqlite db")
add("text", "pdf doc docx pages odt")

const FILE_NAMES: Record<string, FileKind> = {
  dockerfile: "config",
  makefile: "shell",
  "package.json": "package",
  "cargo.toml": "package",
  "pyproject.toml": "package",
  "go.mod": "package",
  "pnpm-lock.yaml": "lock",
  "package-lock.json": "lock",
  "yarn.lock": "lock",
  "bun.lockb": "lock",
  "cargo.lock": "lock",
  ".gitignore": "config",
  ".npmrc": "config",
  license: "text",
  readme: "markdown",
}

/** The kind of a file, from its name or path: `fileKind("src/index.ts")` is `"code"`. */
function fileKind(name: string): FileKind {
  const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? ""
  if (FILE_NAMES[base]) return FILE_NAMES[base]
  if (base.startsWith(".env")) return "config"
  const dot = base.lastIndexOf(".")
  const ext = dot >= 0 ? base.slice(dot + 1) : base
  return EXTENSIONS[ext] ?? "file"
}

const fileIconVariants = cva("pk-file-icon shrink-0", {
  variants: {
    variant: {
      default: "pk-file-icon-variant-default",
      color: "pk-file-icon-variant-color",
    },
  },
  defaultVariants: { variant: "default" },
})

/**
 * The icon of a file, picked from its name (`index.ts`, `package.json`, `.env.local`) or its
 * `kind`. `type="folder"` draws a folder, open with `open`. It is decoration beside the file's
 * name; pass `aria-label` for one that stands alone. With `variant="color"` the kinds take quiet
 * chart hues, so a long listing scans by kind.
 */
function FileIcon({
  name = "",
  kind,
  type = "file",
  open = false,
  variant = "default",
  className,
  ...props
}: Omit<React.ComponentProps<"svg">, "name" | "type"> &
  VariantProps<typeof fileIconVariants> & {
    /** The file's name or path. */
    name?: string
    /** The kind, when the name does not say it. Wins over `name`. */
    kind?: FileKind
    type?: "file" | "folder"
    /** For a folder: drawn open. */
    open?: boolean
  }) {
  const k: FileKind = type === "folder" ? "folder" : (kind ?? fileKind(name))
  const Icon = k === "folder" && open ? FolderOpenIcon : KIND_ICON[k]
  const named = props["aria-label"] != null || props["aria-labelledby"] != null
  return (
    <Icon
      data-slot="file-icon"
      data-kind={k}
      role={named ? "img" : undefined}
      aria-hidden={named ? undefined : true}
      className={cn(fileIconVariants({ variant }), className)}
      {...props}
    />
  )
}

export { FileIcon, fileKind, fileIconVariants, type FileKind }

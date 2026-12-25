"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon as LucideFileIcon,
  FolderIcon,
  InfoIcon,
  MinusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { cn } from "../lib/utils"

type IconComponent = React.ComponentType<React.ComponentProps<"svg">>
type IconName =
  | "arrow-left" | "arrow-right" | "check" | "chevron-down" | "chevron-right" | "close" | "copy"
  | "download" | "external-link" | "file" | "folder" | "info" | "minus" | "more" | "plus"
  | "search" | "settings" | "trash" | "upload"

/**
 * The kit's named marks. A theme swaps any of them with `IconProvider`, and every `<Icon name>`
 * under it draws the theme's drawing: one renderer, many icon sets.
 */
const defaultIcons: Record<IconName, IconComponent> = {
  "arrow-left": ArrowLeftIcon,
  "arrow-right": ArrowRightIcon,
  check: CheckIcon,
  "chevron-down": ChevronDownIcon,
  "chevron-right": ChevronRightIcon,
  close: XIcon,
  copy: CopyIcon,
  download: DownloadIcon,
  "external-link": ExternalLinkIcon,
  file: LucideFileIcon,
  folder: FolderIcon,
  info: InfoIcon,
  minus: MinusIcon,
  more: MoreHorizontalIcon,
  plus: PlusIcon,
  search: SearchIcon,
  settings: SettingsIcon,
  trash: TrashIcon,
  upload: UploadIcon,
}

type IconSet = Partial<Record<IconName, IconComponent>> & Record<string, IconComponent | undefined>

const IconSetContext = React.createContext<IconSet>(defaultIcons)

/**
 * Sets the icon set for every `<Icon name>` inside it. The set is merged over the parent's, so a
 * theme passes only the drawings it changes; it may also add names of its own.
 */
function IconProvider({ icons, children }: { icons: IconSet; children?: React.ReactNode }) {
  const parent = React.useContext(IconSetContext)
  const value = React.useMemo(() => ({ ...parent, ...icons }), [parent, icons])
  return <IconSetContext.Provider value={value}>{children}</IconSetContext.Provider>
}

/** The icon set in effect, for a component that draws a named mark itself. */
function useIconSet(): IconSet {
  return React.useContext(IconSetContext)
}

const iconVariants = cva("pk-icon shrink-0", {
  variants: {
    variant: {
      default: "pk-icon-variant-default",
      image: "pk-icon-variant-image object-contain",
      mask: "pk-icon-variant-mask inline-block bg-current",
    },
    // Sizes are styled through data-size: a class containing "size-" would read, to every
    // `[&_svg:not([class*='size-'])]` rule in the kit, as a size the caller set.
    size: { xs: "", sm: "", default: "", lg: "" },
  },
  defaultVariants: { variant: "default", size: "default" },
})

/** A URL as a CSS `url()`, with quotes, backslashes and line breaks escaped. */
function cssUrl(url: string) {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`
}

type IconProps = Omit<React.ComponentProps<"svg">, "name"> &
  VariantProps<typeof iconVariants> & {
    /** A named mark from the icon set in effect (`IconProvider`). */
    name?: IconName | (string & {})
    /** An icon component, such as a lucide icon. */
    icon?: IconComponent
    /**
     * An image URL. `variant="image"` (the default for `src`) draws it as it is; `variant="mask"`
     * fills its shape with the text color, so a monochrome SVG follows the ink around it.
     */
    src?: string
    /** Drawn while there is no icon, and when `src` fails to load. */
    children?: React.ReactNode
  }

/**
 * One icon, from a component (`icon`), the theme's icon set (`name`) or an image (`src`), at the
 * kit's icon sizes. Icons are decoration beside a label, hidden from assistive technology; pass
 * `aria-label` for an icon that stands alone.
 */
function Icon({
  name,
  icon,
  src,
  variant,
  size = "default",
  className,
  children,
  style,
  ...props
}: IconProps) {
  const set = useIconSet()
  const [failed, setFailed] = React.useState<string | null>(null)
  const named = props["aria-label"] != null || props["aria-labelledby"] != null
  const a11y = { role: named ? "img" : undefined, "aria-hidden": named ? undefined : true } as const
  const shared = {
    "data-slot": "icon",
    "data-size": size,
    ...a11y,
  }

  if (src != null && failed !== src) {
    const v = variant === "mask" ? "mask" : "image"
    const classes = cn(iconVariants({ variant: v, size }), className)
    const fail = () => setFailed(src)
    if (v === "image") {
      return (
        <img
          {...shared}
          data-variant="image"
          src={src}
          alt={named ? (props["aria-label"] as string) : ""}
          draggable={false}
          decoding="async"
          onError={fail}
          className={classes}
          style={style}
        />
      )
    }
    const mask = cssUrl(src)
    return (
      <span
        {...shared}
        aria-label={props["aria-label"]}
        data-variant="mask"
        className={classes}
        style={{ maskImage: mask, WebkitMaskImage: mask, ...style }}
      >
        {/* A mask that fails to load says nothing; this request for the same image does. */}
        <img src={src} alt="" hidden onError={fail} />
      </span>
    )
  }

  const Component = icon ?? (name != null ? set[name] : undefined)
  if (!Component) {
    if (children == null) return null
    return (
      <span
        data-slot="icon"
        data-size={size}
        className={cn(iconVariants({ size }), "inline-flex items-center justify-center", className)}
      >
        {children}
      </span>
    )
  }
  return (
    <Component
      {...shared}
      data-variant="default"
      className={cn(iconVariants({ variant: "default", size }), className)}
      style={style}
      {...props}
    />
  )
}

export { Icon, IconProvider, useIconSet, iconVariants, defaultIcons, type IconName, type IconSet }

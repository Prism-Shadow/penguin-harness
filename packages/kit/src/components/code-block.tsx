"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, incrementFlag, useAncestorFlag } from "../lib/dom-flag"
import { useSwapAnimation } from "../lib/presence"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { pathTitleRow, usePathTitle } from "../lib/path-title"
import { cn } from "../lib/utils"
import { part } from "../lib/part"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import { useCopyToClipboard } from "./copy-button"

const codeBlockVariants = cva(
  "pk-code-block group/code-block relative flex w-full min-w-0 flex-col overflow-hidden",
  {
    variants: {
      variant: {
        default: "pk-code-block-variant-default",
        destructive: "pk-code-block-variant-destructive",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function CodeBlock(
  allProps: React.ComponentProps<"div"> &
    VariantProps<typeof codeBlockVariants> & { size?: "default" | "sm" },
) {
  const { className, variant = "default", size = "default", children, ...props } = allProps
  const hasHeader = hasChildElement(children, (el) => el.type === CodeBlockHeader, true)
  const hasFooter = hasChildElement(children, (el) => el.type === CodeBlockFooter, true)
  return (
    <div
      data-slot="code-block"
      data-variant={variant}
      data-size={size}
      data-has-header={hasHeader ? "" : undefined}
      data-has-footer={hasFooter ? "" : undefined}
      className={cn(codeBlockVariants({ variant }), className)}
      {...props}
    >
      {children}
    </div>
  )
}

function CodeBlockHeader(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="code-block"]', "data-has-header")
  return (
    <div
      ref={composedRef}
      data-slot="code-block-header"
      className={cn(
        "pk-code-block-header flex min-w-0 shrink-0 items-center [&>[data-has-code-block-title]]:min-w-0",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockTitle(allProps: React.ComponentProps<"div">) {
  const { className, ref, children, ...props } = allProps
  const path = usePathTitle(children)
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(titleRef, localRef, ref)
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (!parent || parent.parentElement?.getAttribute("data-slot") !== "code-block-header") return
    return incrementFlag(parent, "data-has-code-block-title")
  }, [])
  return (
    <div
      ref={composedRef}
      data-slot="code-block-title"
      className={cn("pk-code-block-title min-w-0 truncate [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle", path.path && pathTitleRow, className)}
      {...props}
    >
      {path.children}
    </div>
  )
}

function CodeBlockActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-actions"
      className={cn(
        "pk-code-block-actions ms-auto flex shrink-0 items-center [[data-slot=code-block]>&]:absolute [[data-slot=code-block]>&]:z-10 [[data-slot=code-block]>&]:opacity-0 [[data-slot=code-block]>&]:transition-opacity [[data-slot=code-block]>&]:group-focus-within/code-block:opacity-100 [[data-slot=code-block]>&]:group-hover/code-block:opacity-100 [[data-slot=code-block]>&]:pointer-coarse:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockCopyButton({
  value,
  variant = "ghost",
  size = "icon-xs",
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof Button> & { value: string }) {
  const t = useKitStrings()
  const { copied, copy } = useCopyToClipboard({ timeout: 2000 })

  return (
    <>
      <Button
        data-slot="code-block-copy-button"
        data-copied={copied || undefined}
        variant={variant}
        size={size}
        aria-label={copied ? t.copied : t.copy}
        className={cn("pk-code-block-copy-button", className)}
        onClick={(event) => {
          onClick?.(event)
          if (event.defaultPrevented) {
            return
          }
          void copy(value)
        }}
        {...props}
      >
        {/* Both icons share one cell and cross-fade, as CopyButton's: the check scales in as the
            copy icon leaves. */}
        <span aria-hidden className="grid shrink-0 place-items-center">
          <CopyIcon className="col-start-1 row-start-1 transition-[scale,opacity] duration-(--duration-state) ease-(--ease-out) group-data-copied/button:scale-50 group-data-copied/button:opacity-0" />
          <CheckIcon className="col-start-1 row-start-1 scale-50 opacity-0 transition-[scale,opacity] duration-(--duration-state) ease-(--ease-out) group-data-copied/button:scale-100 group-data-copied/button:opacity-100" />
        </span>
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? t.copied : ""}
      </span>
    </>
  )
}

/**
 * The code. While it overflows (a long line, a capped height) it is a tab stop so the keyboard
 * can scroll it, with an inset ring; a well that fits stays out of the tab order. A `tabIndex`
 * you pass wins.
 */
function CodeBlockContent({
  className,
  children,
  style,
  wrap = false,
  lineNumbers = false,
  startLine = 1,
  ref,
  tabIndex,
  ...props
}: React.ComponentProps<"pre"> & {
  wrap?: boolean
  lineNumbers?: boolean
  startLine?: number
}) {
  const scrollRef = useScrollFocusable<HTMLPreElement>(tabIndex)
  const swapRef = React.useRef<HTMLPreElement>(null)
  // Turning wrapping on or off re-flows every line at once: the well eases to its new height and
  // the re-flowed code fades in, instead of the lines jumping.
  useSwapAnimation(swapRef, wrap, { height: true })
  const composedRef = useComposedRefs(scrollRef, swapRef, ref)
  return (
    <pre
      ref={composedRef}
      data-slot="code-block-content"
      data-wrap={wrap || undefined}
      data-numbered={lineNumbers || undefined}
      dir="ltr"
      tabIndex={tabIndex}
      style={{ counterReset: `line ${startLine - 1}`, ...style }}
      className={cn(
        "pk-code-block-content min-h-0 min-w-0 scrollbar-thin overflow-auto text-start font-mono data-wrap:wrap-anywhere data-wrap:whitespace-pre-wrap",
        className
      )}
      {...props}
    >
      <code
        data-slot="code-block-code"
        className="pk-code-block-code grid min-h-lh min-w-max content-start in-data-numbered:grid-cols-[auto_1fr] in-data-wrap:min-w-0"
      >
        {lineNumbers && typeof children === "string"
          ? children
              .replace(/\n$/, "")
              .split("\n")
              .map((line, index) => (
                <CodeBlockLine key={index}>{line}</CodeBlockLine>
              ))
          : children}
      </code>
    </pre>
  )
}

const codeBlockLineVariants = cva(
  "pk-code-block-line relative block min-h-lh after:absolute after:top-0 after:select-none in-data-numbered:col-span-2 in-data-numbered:grid in-data-numbered:grid-cols-subgrid in-data-numbered:[counter-increment:line] in-data-numbered:before:content-[counter(line)] in-data-numbered:before:select-none in-data-numbered:supports-[content:counter(line)_/_'']:before:content-[counter(line)_/_'']",
  {
    variants: {
      variant: {
        default: "pk-code-block-line-variant-default",
        added: "pk-code-block-line-variant-added",
        removed: "pk-code-block-line-variant-removed",
        highlighted: "pk-code-block-line-variant-highlighted",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function CodeBlockLine({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof codeBlockLineVariants>) {
  // An empty line holds a newline so copying a selection keeps blank lines.
  const empty =
    children === undefined ||
    children === null ||
    children === "" ||
    (Array.isArray(children) && children.length === 0)

  return (
    <span
      data-slot="code-block-line"
      data-variant={variant}
      className={cn(codeBlockLineVariants({ variant }), className)}
      {...props}
    >
      <span data-slot="code-block-line-content" className="min-w-0">
        {empty ? "\n" : children}
      </span>
    </span>
  )
}

function CodeBlockFooter(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="code-block"]', "data-has-footer")
  return (
    <div
      ref={composedRef}
      data-slot="code-block-footer"
      className={cn(
        "pk-code-block-footer flex min-w-0 shrink-0 items-center",
        className
      )}
      {...props}
    />
  )
}

/** The name of a character that can't be seen as itself, in its place in a line: it is not of the text. */
const CodeBlockMark = part(
  "span",
  "pk-code-block-mark",
  "mx-px rounded-sm bg-warning/12 px-0.5 font-medium whitespace-nowrap text-warning-ink"
)

export {
  CodeBlock,
  CodeBlockHeader,
  CodeBlockTitle,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockContent,
  CodeBlockLine,
  CodeBlockFooter,
  CodeBlockMark,
  codeBlockVariants,
  codeBlockLineVariants,
}

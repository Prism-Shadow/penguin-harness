"use client"

import * as React from "react"
import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { ExternalLinkIcon } from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { HoverCardContent } from "./hover-card"

/** The host of an http(s) URL without `www.`, or undefined for anything else. */
function hostOf(url: string | undefined) {
  if (!url) return undefined
  try {
    const parsed = new URL(url)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.hostname.replace(/^www\./, "")
      : undefined
  } catch {
    return undefined
  }
}

/** A source an answer cites. Markdown takes a list of these as `citations`. */
interface CitationItem {
  url: string
  title?: string
  /** The quoted passage, one or two lines. */
  summary?: string
}

/**
 * An inline reference to a source: a small marker in the text that opens a card with the source on
 * hover or keyboard focus. Built on HoverCard (Base UI Preview Card).
 */
function Citation({ ...props }: PreviewCardPrimitive.Root.Props) {
  return <PreviewCardPrimitive.Root data-slot="citation" {...props} />
}

/** The marker: the citation's number or a short label, as a link to the source when it has one. */
function CitationTrigger({
  className,
  href,
  children,
  ...props
}: PreviewCardPrimitive.Trigger.Props) {
  const t = useKitStrings()
  const label = typeof children === "string" || typeof children === "number" ? String(children) : undefined
  const external = hostOf(href) !== undefined
  return (
    <PreviewCardPrimitive.Trigger
      data-slot="citation-trigger"
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      aria-label={label ? t.citationSource.replace("{marker}", label) : undefined}
      className={cn(
        "pk-citation-trigger inline-flex max-w-48 items-center justify-center truncate align-super outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        className
      )}
      {...props}
    >
      {children}
    </PreviewCardPrimitive.Trigger>
  )
}

function CitationContent({
  className,
  ...props
}: React.ComponentProps<typeof HoverCardContent>) {
  return (
    <HoverCardContent
      data-slot="citation-content"
      className={cn("pk-citation-content flex w-72 max-w-[calc(100vw-2rem)] flex-col", className)}
      {...props}
    />
  )
}

/** The source's host and title, the title linking to it. */
function CitationSource({
  className,
  href,
  title,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  /** The source URL; its host is shown above the title. */
  href?: string
  /** The source's title. Falls back to the URL. */
  title?: React.ReactNode
}) {
  const host = hostOf(href)
  const heading = title ?? href
  return (
    <div
      data-slot="citation-source"
      className={cn("pk-citation-source flex min-w-0 flex-col", className)}
      {...props}
    >
      {host && (
        <span data-slot="citation-host" className="pk-citation-host truncate" title={host}>
          {host}
        </span>
      )}
      {heading &&
        (href ? (
          <a
            data-slot="citation-title"
            href={href}
            target={host ? "_blank" : undefined}
            rel={host ? "noreferrer" : undefined}
            className="pk-citation-title line-clamp-2 wrap-break-word outline-none"
          >
            {heading}
            {host && <ExternalLinkIcon aria-hidden className="ms-1 inline-block size-3 align-baseline" />}
          </a>
        ) : (
          <span data-slot="citation-title" className="pk-citation-title line-clamp-2 wrap-break-word">
            {heading}
          </span>
        ))}
      {children}
    </div>
  )
}

/** A passage quoted from the source. */
function CitationQuote({ className, ...props }: React.ComponentProps<"blockquote">) {
  return (
    <blockquote
      data-slot="citation-quote"
      className={cn("pk-citation-quote line-clamp-4 wrap-break-word", className)}
      {...props}
    />
  )
}

export {
  Citation,
  CitationTrigger,
  CitationContent,
  CitationSource,
  CitationQuote,
  type CitationItem,
}

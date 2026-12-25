"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { ExternalLinkIcon, GlobeIcon } from "lucide-react"
import { closesWithPage } from "../lib/page-overlays"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import { PopoverContent } from "./popover"

const CitationRoot = closesWithPage(PopoverPrimitive.Root)

const CitationContext = React.createContext<{ index?: number; href?: string }>({})

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""))

function hostOf(href?: string) {
  if (!href) return undefined
  try {
    return new URL(href).hostname.replace(/^www\./, "")
  } catch {
    return href
  }
}

/**
 * A numbered reference in text that shows its source: the marker opens a card on hover, focus or
 * a tap, with the source's title, an excerpt and a link. `index` is the number the marker shows
 * and `href` the source's address.
 */
function Citation({
  index,
  href,
  ...props
}: PopoverPrimitive.Root.Props & {
  /** The number shown in the marker, from 1. */
  index?: number
  /** The source's address. The card shows its host and links to it. */
  href?: string
}) {
  return (
    <CitationContext.Provider value={{ index, href }}>
      <CitationRoot data-slot="citation" {...props} />
    </CitationContext.Provider>
  )
}

/** The marker in the text. Without children it shows the citation's number. */
function CitationTrigger({ className, children, ...props }: PopoverPrimitive.Trigger.Props) {
  const t = useKitStrings()
  const { index } = React.useContext(CitationContext)
  // The marker must stay on the line of the word it cites, and in Chinese the 。 after it must not
  // open the next line. Chromium allows a break on either side of an inline-flex button whatever
  // text sits next to it, so the button goes inside a no-wrap span with a word joiner at each end:
  // the span forbids the breaks around the button, and the joiners, being text, forbid the breaks
  // between the span and the words on either side. The joiners must take no room: see
  // .pk-citation-marker.
  return (
    <span data-slot="citation-marker" className="pk-citation-marker whitespace-nowrap">
      {"\u2060"}
      <PopoverPrimitive.Trigger
        data-slot="citation-trigger"
        openOnHover
        delay={200}
        aria-label={index != null ? fill(t.citationSource, { index }) : undefined}
        className={cn("pk-citation-trigger inline-flex items-center justify-center align-super", className)}
        {...props}
      >
        {children ?? index}
      </PopoverPrimitive.Trigger>
      {"\u2060"}
    </span>
  )
}

/**
 * The card. It accepts PopoverContent's props, such as `side` and `align`. Its name is the
 * CitationTitle inside it, else "Source 2" (the citation's number), else "Source".
 */
function CitationContent({ className, side = "top", ...props }: React.ComponentProps<typeof PopoverContent>) {
  const t = useKitStrings()
  const { index } = React.useContext(CitationContext)
  return (
    <PopoverContent
      data-slot="citation-content"
      aria-label={index != null ? fill(t.citationSource, { index }) : t.citation}
      side={side}
      className={cn("pk-citation-content w-80 max-w-[calc(100vw-(--spacing(8)))]", className)}
      {...props}
    />
  )
}

/**
 * Where the source lives: a globe and the host of the citation's `href`, as a link that opens in
 * a new tab. Children replace the host, such as a site's name; an image child replaces the globe.
 */
function CitationSource({ className, children, icon, ...props }: React.ComponentProps<"a"> & { icon?: React.ReactNode }) {
  const t = useKitStrings()
  const { href } = React.useContext(CitationContext)
  const url = props.href ?? href
  return (
    <a
      data-slot="citation-source"
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className={cn("pk-citation-source flex min-w-0 items-center", className)}
      {...props}
    >
      <span aria-hidden="true" className="pk-citation-source-icon flex shrink-0">
        {icon ?? <GlobeIcon />}
      </span>
      <span className="min-w-0 flex-1 truncate">{children ?? hostOf(url)}</span>
      <ExternalLinkIcon aria-hidden="true" className="pk-citation-source-open shrink-0" />
      <span className="sr-only">({t.openSource})</span>
    </a>
  )
}

/** The source's title. It names the card (Popover's title), and is cut after two lines. */
function CitationTitle({ className, ref, ...props }: React.ComponentProps<"div">) {
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title, lines: true })
  const composedRef = useComposedRefs(ref, titleRef)
  return (
    <PopoverPrimitive.Title
      ref={composedRef}
      data-slot="citation-title"
      render={<div />}
      className={cn("pk-citation-title line-clamp-2 wrap-break-word", className)}
      {...props}
    />
  )
}

/** An excerpt from the source. It is cut after four lines. */
function CitationDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="citation-description" className={cn("pk-citation-description line-clamp-4 wrap-break-word", className)} {...props} />
}

export { Citation, CitationTrigger, CitationContent, CitationSource, CitationTitle, CitationDescription }

import * as React from "react"
import { ChevronRightIcon, CircleCheckIcon, CircleXIcon } from "lucide-react"
import { Button, cn, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { ExampleView } from "./component-preview"
import { ExampleArt, hasArt, HeroArt } from "./pattern-art"
import { htmlLang, usePrefs } from "./prefs"
import { loadExampleSource } from "./registry"
import { strings } from "./strings"

/**
 * The MDX parts of a pattern page (src/content/patterns). A page for people shows the pattern
 * first and keeps the words short (DESIGN.md §Voice R13); the full rules live in
 * src/content/patterns/agent/<slug>.md, which the page's Markdown variant appends.
 *
 *   <Hero name="tool-approval" />   the whole pattern, rendered at load (src/site/pattern-art.tsx)
 *   <Anatomy>1. …</Anatomy>          what the hero's numbered pins point at, at most five
 *   ## Guidelines
 *   <Guidelines>- …</Guidelines>     at most five rules, one sentence each
 *   ## Do and don't
 *   <DoDont>                         pairs, side by side from sm, each a static picture
 *     <Do art="surface-filter-popover">caption</Do>             a picture from pattern-art.tsx
 *     <Dont example="pattern-approval-summary">caption</Dont>   or a demo under src/examples
 *   </DoDont>
 *   ## Related                       a list of links
 *   ## Code
 *   <PatternCode example="pattern-approval-flow" />   one collapsed source
 *
 * Each part wraps ordinary Markdown, so the `.md` variant (scripts/lib/agent-docs.mjs) keeps the
 * text and its links are checked like any other link.
 */

export function Hero({ name }: { name: string }) {
  const { lang } = usePrefs()
  return (
    <figure
      lang={htmlLang(lang)}
      className="kit-pattern-hero bg-muted/40 my-6 flex min-h-64 w-full items-center justify-center overflow-hidden rounded-2xl border px-4 py-8 sm:px-10 sm:py-10"
      data-hero={name}
    >
      <HeroArt name={name} />
    </figure>
  )
}

/** The legend of the hero's numbered pins: a numbered list, under an optional title naming the
 *  state the pins are drawn in (a hero with a state switcher). */
export function Anatomy({
  title,
  letters,
  children,
}: {
  title?: string
  /** Letter the legend (A, B, C…) for a hero whose pins are letters, because the picture has
   *  digits of its own (Citations: the markers). */
  letters?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className={cn("kit-anatomy -mt-2 mb-10", letters && "[&>ol>li]:before:content-[counter(pin,upper-alpha)]")}>
      {title ? <p className="text-muted-foreground mb-2 text-sm">{title}</p> : null}
      {children}
    </div>
  )
}

/** The page's rules: at most five, one sentence each. */
export function Guidelines({ children }: { children?: React.ReactNode }) {
  return <div className="kit-guidelines my-4">{children}</div>
}

/**
 * The pairs share the grid's rows: each example is a subgrid of three (its label, its frame, its
 * caption), so the two frames of a pair are one height and their captions start on one line,
 * however the captions wrap.
 */
export function DoDont({ children }: { children?: React.ReactNode }) {
  return <div className="kit-dodont mt-6 -mb-2 grid grid-cols-1 gap-x-4 sm:grid-cols-2">{children}</div>
}

function Example({
  kind,
  example,
  art,
  children,
}: {
  kind: "do" | "dont"
  /** A demo under src/examples, rendered as is. */
  example?: string
  /** A picture from src/site/pattern-art.tsx. */
  art?: string
  children?: React.ReactNode
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const Icon = kind === "do" ? CircleCheckIcon : CircleXIcon
  return (
    <figure className="kit-dodont-item row-span-3 mb-8 grid min-w-0 grid-rows-subgrid" data-kind={kind}>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <Icon aria-hidden className={cn("size-4 shrink-0", kind === "do" ? "text-success" : "text-destructive")} />
        {kind === "do" ? t.patternDo : t.patternDont}
      </div>
      <div
        lang={htmlLang(lang)}
        // A picture, not a control: nothing in it takes the focus or a click.
        inert
        className="bg-muted/40 flex min-w-0 items-start justify-center rounded-xl border p-4 sm:min-h-48 sm:p-5"
      >
        {art && hasArt(art) ? <ExampleArt name={art} /> : example ? <ExampleView name={example} /> : null}
      </div>
      {/* Always rendered, so a pair with one caption keeps its three rows. Inline code keeps the
          caption's line height: its own line box is shorter than the line's. */}
      <figcaption className="kit-dodont-caption mt-2.5 text-sm/5 text-pretty [&_code]:leading-none">{children}</figcaption>
    </figure>
  )
}

export const Do = (props: Omit<React.ComponentProps<typeof Example>, "kind">) => <Example kind="do" {...props} />
export const Dont = (props: Omit<React.ComponentProps<typeof Example>, "kind">) => <Example kind="dont" {...props} />

/** One collapsed source at the end of the page: a live demo's file under src/examples. */
/** The pattern's code, collapsed. `label` names the picture on the page the code draws, when
 *  that is not the hero. */
export function PatternCode({ example, label }: { example: string; label?: string }) {
  const [source, setSource] = React.useState<string | null>(null)
  React.useEffect(() => {
    let live = true
    loadExampleSource(example).then((s) => {
      if (live) setSource(s)
    })
    return () => {
      live = false
    }
  }, [example])
  return (
    <Collapsible className="my-4">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" className="group h-auto min-h-8 max-w-full items-start justify-start py-1.5 text-left whitespace-normal" />}>
        {/* Right when closed, down when open: the convention every disclosure on the site uses. */}
        <ChevronRightIcon data-icon="inline-start" className="mt-0.5 group-data-[panel-open]:rotate-90" />
        <span className="flex min-w-0 flex-wrap gap-x-2">
          {label ? <span>{label}</span> : null}
          <span className={cn("min-w-0 font-mono break-all", label && "text-muted-foreground")}>
            {example}.tsx
          </span>
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-3" lang="en">
          {source ? <CodeView code={source} title={`${example}.tsx`} /> : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

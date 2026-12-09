import * as React from "react"
import { CheckIcon, CircleCheckIcon, CircleXIcon, XIcon } from "lucide-react"
import { cn } from "@prismshadow/penguin-kit"

import { ComponentPreview } from "./component-preview"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

/**
 * The MDX parts of a pattern page (src/content/patterns, documented on /patterns/how-to-use-patterns).
 * Each one wraps ordinary Markdown, so the page's `.md` variant (scripts/lib/agent-docs.mjs) keeps
 * the same text and its links are checked like any other link:
 *
 *   <WhenToUse>              the "Use when / Don't use when" pair under the summary
 *     <Use>- …</Use>
 *     <DontUse>- …</DontUse>
 *   </WhenToUse>
 *   <ComponentsUsed>- [Name](/docs/components/x): what it does here</ComponentsUsed>
 *   <DoDont>                 live examples, each a ComponentPreview with View Code
 *     <Do example="pattern-x-do">caption</Do>
 *     <Dont example="pattern-x-dont">caption</Dont>
 *   </DoDont>
 */

export function WhenToUse({ children }: { children?: React.ReactNode }) {
  return <div className="kit-when my-6 grid gap-3 sm:grid-cols-2">{children}</div>
}

function WhenColumn({ kind, children }: { kind: "use" | "dont"; children?: React.ReactNode }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const Icon = kind === "use" ? CheckIcon : XIcon
  return (
    <section className="kit-when-column rounded-xl border p-4" data-kind={kind}>
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <Icon aria-hidden className={cn("size-4", kind === "use" ? "text-success" : "text-destructive")} />
        {kind === "use" ? t.patternUse : t.patternDontUse}
      </h3>
      <div className="kit-when-body mt-2 text-sm">{children}</div>
    </section>
  )
}

export const Use = ({ children }: { children?: React.ReactNode }) => <WhenColumn kind="use">{children}</WhenColumn>
export const DontUse = ({ children }: { children?: React.ReactNode }) => <WhenColumn kind="dont">{children}</WhenColumn>

/** The kit components a pattern is built from: a list of links to their pages. */
export function ComponentsUsed({ children }: { children?: React.ReactNode }) {
  return <div className="kit-components-used my-6">{children}</div>
}

export function DoDont({ children }: { children?: React.ReactNode }) {
  return <div className="kit-dodont my-6 flex flex-col gap-8">{children}</div>
}

function Example({
  kind,
  example,
  align,
  hideCode,
  compact,
  children,
}: {
  kind: "do" | "dont"
  /** The demo under src/examples, rendered live with View Code. */
  example: string
  align?: "center" | "start" | "end"
  /** Passed to the ComponentPreview: the Design pages show their examples without code. */
  hideCode?: boolean
  compact?: boolean
  children?: React.ReactNode
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const Icon = kind === "do" ? CircleCheckIcon : CircleXIcon
  return (
    <figure className="kit-dodont-item" data-kind={kind}>
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon aria-hidden className={cn("size-4", kind === "do" ? "text-success" : "text-destructive")} />
        {kind === "do" ? t.patternDo : t.patternDont}
      </div>
      <ComponentPreview name={example} align={align} hideCode={hideCode} compact={compact} className="mt-3 mb-3" />
      {children ? <figcaption className="kit-dodont-caption text-muted-foreground text-sm text-pretty">{children}</figcaption> : null}
    </figure>
  )
}

export const Do = (props: Omit<React.ComponentProps<typeof Example>, "kind">) => <Example kind="do" {...props} />
export const Dont = (props: Omit<React.ComponentProps<typeof Example>, "kind">) => <Example kind="dont" {...props} />

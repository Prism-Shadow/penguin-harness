import * as React from "react"
import { Link } from "react-router"
import { Alert, AlertDescription, Kbd, KbdGroup, cn, kitStrings, type KitStrings } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { ComponentPreview } from "./component-preview"
import { useScrollFocusable } from "./scroll-focus"
import { slugText } from "./slug"

/** The text of a heading's children, inline code and links included. */
function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

function heading(level: 2 | 3) {
  const Tag = `h${level}` as const
  return function Heading({ children, className, id: givenId, ...props }: React.ComponentProps<"h2">) {
    // MDX headings arrive with a unique id from the build (vite.config.ts, src/site/slug.ts).
    const id = givenId ?? slugText(textOf(children))
    return (
      <Tag
        id={id}
        data-toc={level}
        className={cn(level === 2 ? "kit-h2" : "kit-h3", className)}
        {...props}
      >
        {children}
      </Tag>
    )
  }
}

function Pre({ children }: React.ComponentProps<"pre">) {
  const child = React.Children.only(children) as React.ReactElement<{ className?: string; children?: string }>
  const lang = /language-(\w+)/.exec(child.props.className ?? "")?.[1] ?? "tsx"
  return <CodeView code={String(child.props.children ?? "")} lang={lang} className="my-4" />
}

function Anchor({ href = "", children, ...props }: React.ComponentProps<"a">) {
  if (href.startsWith("/")) {
    return (
      <Link to={href} className="kit-link" {...props}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} className="kit-link" target="_blank" rel="noreferrer" {...props}>
      {children}
    </a>
  )
}

function Passthrough({ children }: { children?: React.ReactNode }) {
  return <>{children}</>
}

function Callout({ children, title }: { children?: React.ReactNode; title?: string; icon?: React.ReactNode }) {
  return (
    <Alert className="my-6">
      {title ? <strong>{title}</strong> : null}
      {/* text-pretty, not the kit's text-balance: balancing a long callout at 390 leaves a wide
          empty strip on the right of every line. */}
      <AlertDescription className="text-pretty">{children}</AlertDescription>
    </Alert>
  )
}

function Steps({ children }: { children?: React.ReactNode; className?: string }) {
  return <div className="kit-steps">{children}</div>
}

function Step({ children }: { children?: React.ReactNode }) {
  return <h3 className="kit-step">{children}</h3>
}

function Table(props: React.ComponentProps<"table">) {
  const ref = useScrollFocusable<HTMLDivElement>()
  return (
    <div ref={ref} className="kit-table-wrap">
      <table {...props} />
    </div>
  )
}

/** Every KitStrings key with its English and Chinese text, read from the installed kit. */
function KitStringsTable() {
  const keys = Object.keys(kitStrings.en) as (keyof KitStrings)[]
  return (
    <Table>
      <thead>
        <tr>
          <th>Key</th>
          <th>en</th>
          <th>zh</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <td>
              <code>{k}</code>
            </td>
            <td lang="en">{kitStrings.en[k]}</td>
            <td lang="zh-CN">{kitStrings.zh[k]}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

export const mdxComponents = {
  KitStringsTable,
  h2: heading(2),
  h3: heading(3),
  pre: Pre,
  a: Anchor,
  table: Table,
  ComponentPreview,
  Callout,
  Steps,
  Step,
  CodeTabs: Passthrough,
  TabsList: () => null,
  TabsTrigger: () => null,
  TabsContent: Passthrough,
  ComponentSource: () => null,
  Link: Anchor,
  Kbd,
  KbdGroup,
  Image: ({ src, alt = "", className }: { src?: string; alt?: string; className?: string; width?: number; height?: number }) => (
    <img src={src} alt={alt} className={cn("my-6 rounded-xl border", className)} loading="lazy" />
  ),
}

import * as React from "react"
import { CodeXmlIcon } from "lucide-react"
import { Link } from "react-router"
import { Button, CodeBlock, CodeBlockContent, CodeBlockLine, Sheet, SheetContent, SheetHeader, SheetTitle, cn, useHighlightedCode } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"

/** The apps' own files, read for what is said of them and shown on a press. */
const files = import.meta.glob<string>("./shops/*.tsx", { query: "?raw", import: "default", eager: true })
const kebab = (name: string) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-").toLowerCase()
const known = new Map(components.map((c) => [c.slug, c]))

/** The component a name belongs to: SegmentedItem is Segmented's. */
function partOf(name: string) {
  const words = kebab(name.trim()).split("-")
  while (words.length && !known.has(words.join("-"))) words.pop()
  return words.length ? words.join("-") : undefined
}

/** What of the kit a file draws with, as the components' pages name it, and how long the file is. */
function read(name: string) {
  const source = files[`./shops/${name}.tsx`]
  const taken = source.match(/import \{([^}]*)\} from "@prismshadow\/penguin-kit"/)?.[1] ?? ""
  const parts = new Set(taken.split(",").map(partOf).filter((s) => s !== undefined))
  return { source, lines: source.trimEnd().split("\n").length, parts: [...parts].map((s) => known.get(s)!) }
}

const copy = {
  en: { code: (n: number) => `Its code, ${n} lines`, with: "Drawn with " },
  zh: { code: (n: number) => `看代码，${n} 行`, with: "用到 " },
} satisfies Record<Lang, unknown>

/** What an app is made of: the kit's parts in it, each a way to its page, and its file. */
export function MadeOf({ file, className }: { file: string; className?: string }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [open, setOpen] = React.useState(false)
  const { source, lines, parts } = React.useMemo(() => read(file), [file])
  return (
    <div className={cn("flex flex-col items-start gap-4", className)}>
      <p className="max-w-md text-sm text-pretty text-muted-foreground">
        {t.with}
        {parts.map((c, i) => (
          <React.Fragment key={c.slug}>
            {i ? (lang === "zh" ? "、" : ", ") : null}
            <Link to={`/docs/components/${c.slug}`} className="kit-link">
              {c.title}
            </Link>
          </React.Fragment>
        ))}
      </p>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CodeXmlIcon />
        {t.code(lines)}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full sm:max-w-3xl">
          <SheetHeader>
            <SheetTitle>{file}.tsx</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">{open ? <Code source={source} /> : null}</div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function Code({ source }: { source: string }) {
  const lines = useHighlightedCode(source.trimEnd(), "tsx")
  return (
    <CodeBlock>
      <CodeBlockContent>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

/** Draws what is in it when the reader is on the way to it. Its room is kept from the start. */
export function WhenNear({ className, children, ...props }: React.ComponentProps<"div">) {
  const place = React.useRef<HTMLDivElement>(null)
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver(([entry]) => entry.isIntersecting && (setNear(true), eye.disconnect()), { rootMargin: "600px 0px" })
    eye.observe(place.current!)
    return () => eye.disconnect()
  }, [])
  return (
    <div ref={place} className={className} {...props}>
      {near ? <React.Suspense>{children}</React.Suspense> : null}
    </div>
  )
}

/** Whether enough of a place is on screen for what is in it to play. */
export function useInSight(ref: React.RefObject<HTMLElement | null>, threshold = 0.4) {
  const [seen, setSeen] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold })
    eye.observe(ref.current!)
    return () => eye.disconnect()
  }, [ref, threshold])
  return seen
}

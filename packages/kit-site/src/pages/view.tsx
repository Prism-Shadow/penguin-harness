import { useParams } from "react-router"

import { loadBlock } from "../site/blocks"
import { ExampleView, isBlockExample } from "../site/component-preview"
import { useKept } from "../site/keep"
import { usePrefs } from "../site/prefs"
import { exampleNames } from "../site/registry"
import { strings } from "../site/strings"

/** /view/<name>: a demo alone, filling its window (the frame a docs page shows a whole-window demo in). */
export function ViewPage() {
  const { name = "" } = useParams()
  if (!exampleNames.has(name)) return <NothingHere />
  // The frame is a page of its own, so it gets an h1 (hidden: the demo is what is shown).
  const heading = <h1 className="sr-only">{name.replace(/-/g, " ")}</h1>
  // A block (a whole app shell) fills the frame edge to edge, as in ui.shadcn.com's view route. It
  // brings its own <main> (SidebarInset), so the heading sits in a banner instead.
  if (isBlockExample(name)) {
    return (
      <div className="bg-background min-h-svh" data-view={name}>
        <header className="sr-only">{heading}</header>
        <ExampleView name={name} />
      </div>
    )
  }
  return (
    <main className="flex min-h-svh items-center justify-center p-10" data-view={name}>
      {heading}
      <ExampleView name={name} />
    </main>
  )
}

/** /view/blocks/<name>: the block alone, filling the viewport (the iframe /blocks previews). */
export function BlockView() {
  const { name = "" } = useParams()
  const Block = useKept(`block:${name}`, () => loadBlock(name))
  if (!Block) return <NothingHere />
  return (
    <div className="bg-background min-h-svh" data-view-block={name}>
      <Block />
    </div>
  )
}

/** An address under /view that names nothing: said plainly, in a window without the site round it. */
export function NothingHere() {
  const { lang } = usePrefs()
  const t = strings[lang].nothingHere
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-lg font-medium">{t.title}</h1>
      <p className="text-muted-foreground text-pretty">
        {t.body}{" "}
        <a href={import.meta.env.BASE_URL} className="kit-link">
          {t.home}
        </a>
      </p>
    </main>
  )
}

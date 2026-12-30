import * as React from "react"
import { CodeXmlIcon } from "lucide-react"
import { Link } from "react-router"
import { Button, CodeBlock, CodeBlockContent, CodeBlockLine, Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, Tabs, TabsContent, TabsList, TabsTrigger, cn, useHighlightedCode } from "@prismshadow/penguin-kit"

import { useAsked } from "../site/ask-again"
import { NotHere } from "../site/not-here"
import { type Lang, usePrefs } from "../site/prefs"
import { agentCode } from "./agent-code"
import { type AppName, linesOf } from "./app-lines"

/** The apps' own files. One is loaded when somebody asks for it. */
const files = import.meta.glob<{ default: string }>("./apps/*/*.tsx", { query: "?raw" })

const copy = {
  en: {
    wrote: (lines: number, drawing: number) => `The Agent wrote ${lines} lines for this app${drawing ? `, and ${drawing} lines of drawing` : ""}. `,
    comma: ", ",
    and: " and ",
    came: " came from Penguin Kit.",
    code: "See the code",
    app: "App",
    art: "Drawing",
  },
  zh: {
    wrote: (lines: number, drawing: number) => `Agent 写了 ${lines} 行${drawing ? `，另有 ${drawing} 行画图` : ""}。`,
    comma: "、",
    and: "、",
    came: " 来自 Penguin Kit，不用它写。",
    code: "看代码",
    app: "应用",
    art: "画图",
  },
} satisfies Record<Lang, unknown>

/** What an app cost to write: its lines, the kit's parts that weren't written, each a way to its page, and the code. */
export function MadeOf({ app, className }: { app: AppName; className?: string }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const { lines, drawing, parts } = linesOf(app)
  return (
    <div className={cn("flex flex-col items-start gap-3", className)}>
      <p className="max-w-md text-pretty">
        {t.wrote(lines, drawing)}
        {parts.map((part, i) => (
          <React.Fragment key={part.slug}>
            {i === 0 ? null : i === parts.length - 1 ? t.and : t.comma}
            <Link to={`/docs/components/${part.slug}`} className="kit-link">
              {part.title}
            </Link>
          </React.Fragment>
        ))}
        {t.came}
      </p>
      <Sheet>
        <SheetTrigger render={<Button variant="outline" size="sm" />}>
          <CodeXmlIcon />
          {t.code}
        </SheetTrigger>
        <SheetContent className="w-full sm:max-w-3xl">
          <Tabs defaultValue="app" className="min-h-0 flex-1">
            <SheetHeader>
              <SheetTitle>{t.code}</SheetTitle>
              {drawing ? (
                <TabsList>
                  <TabsTrigger value="app">{t.app}</TabsTrigger>
                  <TabsTrigger value="art">{t.art}</TabsTrigger>
                </TabsList>
              ) : null}
            </SheetHeader>
            {(["app", "art"] as const).map((file) => (
              <TabsContent key={file} value={file} className="min-h-0 overflow-auto px-4 pb-4">
                <Code file={`./apps/${app}/${file}.tsx`} />
              </TabsContent>
            ))}
          </Tabs>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function Code({ file }: { file: string }) {
  const { value, failed, again } = useAsked(files[file])
  const lines = useHighlightedCode(value ? agentCode(value.default) : "", "tsx")
  if (value === undefined) return <NotHere part="code" failed={failed} again={again} className="h-64 rounded-lg" />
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

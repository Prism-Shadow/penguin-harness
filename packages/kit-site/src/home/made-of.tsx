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
    wrote: (lines: number) => `The Agent wrote ${lines} lines. `,
    took: (lines: number, parts: number) => `${lines} lines by the Agent, ${parts} parts from the kit.`,
    comma: ", ",
    and: " and ",
    came: " came from Penguin Kit.",
    code: "See the code",
    app: "App",
    art: "Drawing",
  },
  zh: {
    wrote: (lines: number) => `Agent 写了 ${lines} 行。`,
    took: (lines: number, parts: number) => `Agent 写了 ${lines} 行，用了 ${parts} 个现成的组件。`,
    comma: "、",
    and: "、",
    came: " 来自 Penguin Kit。",
    code: "看代码",
    app: "应用",
    art: "画图",
  },
} satisfies Record<Lang, unknown>

/** What an app cost to write: its lines, the kit's parts that weren't written, each a way to its page, and the code. */
export function MadeOf({ app, short, className }: { app: AppName; short?: boolean; className?: string }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const { lines, parts } = linesOf(app)
  return (
    <div className={cn("flex flex-col items-start gap-3", className)}>
      {short ? (
        <p className="text-pretty">{t.took(lines, parts.length)}</p>
      ) : (
        <p className="max-w-md text-pretty">
          {t.wrote(lines)}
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
      )}
      <Sheet>
        <SheetTrigger render={<Button variant="outline" size="sm" />}>
          <CodeXmlIcon />
          {t.code}
        </SheetTrigger>
        <SheetContent className="w-full sm:max-w-3xl">
          <Tabs defaultValue="app" className="min-h-0 flex-1">
            <SheetHeader>
              <SheetTitle>{t.code}</SheetTitle>
              {files[`./apps/${app}/art.tsx`] ? (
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

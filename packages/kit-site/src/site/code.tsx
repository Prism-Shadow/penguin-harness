import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button, cn } from "@prismshadow/penguin-kit"
import type { HighlighterCore } from "shiki/core"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

let highlighter: Promise<HighlighterCore> | null = null

function getHighlighter() {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ])
    return createHighlighterCore({
      themes: [import("shiki/themes/github-light-default.mjs"), import("shiki/themes/github-dark-default.mjs")],
      langs: [
        import("shiki/langs/tsx.mjs"),
        import("shiki/langs/bash.mjs"),
        import("shiki/langs/css.mjs"),
        import("shiki/langs/json.mjs"),
      ],
      engine: createJavaScriptRegexEngine(),
    })
  })()
  return highlighter
}

const LANGS = new Set(["tsx", "bash", "css", "json"])

export function CodeView({
  code,
  lang = "tsx",
  className,
}: {
  code: string
  lang?: string
  className?: string
}) {
  const [html, setHtml] = React.useState<string | null>(null)
  const language = LANGS.has(lang) ? lang : lang === "ts" || lang === "jsx" || lang === "js" ? "tsx" : null

  React.useEffect(() => {
    let live = true
    if (!language) return
    getHighlighter().then((h) => {
      if (!live) return
      setHtml(
        h.codeToHtml(code.trimEnd(), {
          lang: language,
          themes: { light: "github-light-default", dark: "github-dark-default" },
          defaultColor: false,
        }).replace("<pre ", '<pre tabindex="0" ')
      )
    })
    return () => {
      live = false
    }
  }, [code, language])

  return (
    <div className={cn("group/code relative", className)}>
      {html ? (
        <div className="kit-code" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="kit-code-plain" tabIndex={0}>
          <code>{code.trimEnd()}</code>
        </pre>
      )}
      <CopyCode code={code} />
    </div>
  )
}

function CopyCode({ code }: { code: string }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const [copied, setCopied] = React.useState(false)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? t.copied : t.copy}
      className="absolute top-2 right-2 opacity-0 transition-opacity group-hover/code:opacity-100 focus-visible:opacity-100"
      onClick={async () => {
        await navigator.clipboard.writeText(code.trimEnd())
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  )
}

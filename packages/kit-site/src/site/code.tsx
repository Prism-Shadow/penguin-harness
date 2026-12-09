import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button, cn, highlightCode } from "@prismshadow/penguin-kit"

import { htmlLang, usePrefs } from "./prefs"
import { strings } from "./strings"

/**
 * A docs code block. Highlighting is the kit's own (highlightCode, with the token-drawn
 * penguinCodeTheme), so the site's snippets and the kit's CodeBlock colour code the same way.
 */
export function CodeView({
  code,
  lang = "tsx",
  className,
}: {
  code: string
  lang?: string
  className?: string
}) {
  const text = code.trimEnd()
  const [lines, setLines] = React.useState<React.ReactNode[] | null>(null)

  React.useEffect(() => {
    let live = true
    setLines(null)
    highlightCode(text, lang).then((l) => {
      if (live) setLines(l)
    })
    return () => {
      live = false
    }
  }, [text, lang])

  return (
    <div className={cn("group/code relative", className)}>
      <pre className="kit-code-plain" tabIndex={0} data-language={lang}>
        <code>
          {lines
            ? lines.map((line, i) => (
                <React.Fragment key={i}>
                  {line}
                  {i < lines.length - 1 ? "\n" : null}
                </React.Fragment>
              ))
            : text}
        </code>
      </pre>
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
      lang={htmlLang(lang)}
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

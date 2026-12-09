import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button, cn, highlightCode } from "@prismshadow/penguin-kit"

import { htmlLang, usePrefs } from "./prefs"
import { strings } from "./strings"

/**
 * A docs code block. Highlighting is the kit's own (highlightCode, with the token-drawn
 * penguinCodeTheme), so the site's snippets and the kit's CodeBlock color code the same way.
 */
export function CodeView({
  code,
  lang = "tsx",
  title,
  className,
}: {
  code: string
  lang?: string
  /** A file name shown over the code (a fence's `title="package.json"`). */
  title?: string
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
    <div className={cn("group/code relative", title && "kit-code-titled", className)}>
      {title ? (
        <div className="kit-code-title" lang="en">
          {title}
        </div>
      ) : null}
      {/* A ```text fence is a prompt to paste or prose: it wraps instead of scrolling sideways. */}
      <pre className={cn("kit-code-plain", lang === "text" && "whitespace-pre-wrap")} tabIndex={0} data-language={lang}>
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
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        lang={htmlLang(lang)}
        aria-label={copied ? t.copied : t.copy}
        // Always shown, as on ui.shadcn.com: on a phone there is no hover to reveal it.
        className="kit-code-copy absolute top-2 right-2"
        onClick={async () => {
          await navigator.clipboard.writeText(code.trimEnd())
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
      {/* Outside the button: a label change on the focused button is not announced, this region is. */}
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? t.copied : ""}
      </span>
    </>
  )
}

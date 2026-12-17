import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button, cn, FileIcon, highlightCode } from "@prismshadow/penguin-kit"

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
  numbered: numberedProp,
  className,
}: {
  code: string
  lang?: string
  /** A file name shown over the code (a fence's `title="package.json"`). */
  title?: string
  /** `false` turns the line numbers off (a fence's `nonumbers`). */
  numbered?: boolean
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

  // Each line is its own span, so a block of three lines or more can number them (app.css). A
  // ```text fence is prose or a prompt: it wraps instead of scrolling sideways, and is not numbered.
  // A tree (├── └──) is the exception: wrapped, its branches lose their names, so it scrolls.
  const rows: React.ReactNode[] = lines ?? text.split("\n")
  const wraps = lang === "text" && !/[├└]──/.test(text)
  const numbered = numberedProp ?? (lang !== "text" && rows.length > 2)

  return (
    <div
      className={cn("kit-code group/code relative", title && "kit-code-titled", className)}
      data-single-line={(!title && rows.length === 1) || undefined}
    >
      {title ? (
        <div className="kit-code-title" lang="en">
          <FileIcon name={title} aria-hidden />
          {title}
        </div>
      ) : null}
      <pre
        className={cn("kit-code-plain", wraps && "whitespace-pre-wrap")}
        tabIndex={0}
        data-language={lang}
        data-line-numbers={numbered || undefined}
        // Over 25 lines the block stops at 32rem and scrolls, with a fade at its foot (app.css).
        data-tall={rows.length > 25 || undefined}
      >
        <code>
          {rows.map((line, i) => (
            <React.Fragment key={i}>
              <span className="kit-code-line">{line}</span>
              {i < rows.length - 1 ? "\n" : null}
            </React.Fragment>
          ))}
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

import * as React from "react"
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Spinner, cn } from "@prismshadow/penguin-kit"

import type { Failed } from "./ask-again"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

export type Part = "app" | "code" | "page"

/** An app is taller than a phone's window, and its middle can be out of sight: what is said of it stands near its top. */
const TOP = "justify-start pt-20"

/**
 * Stands where a part of a page will be: it is on its way, or it didn't come and can be asked for
 * again. After a new version of the site it can't, nor where the browser holds on to a failure: then the page is loaded anew.
 */
export function NotHere({ part, failed, again, className }: { part: Part; failed?: Failed; again: () => Promise<unknown>; className?: string }) {
  const { lang } = usePrefs()
  const words = strings[lang].part
  const t = words[part]
  const [asking, setAsking] = React.useState(false)
  const [tries, setTries] = React.useState(0)
  const retry = React.useCallback(async () => {
    setAsking(true)
    await again()
    setTries((n) => n + 1)
    setAsking(false)
  }, [again])
  // Back on the line, it asks by itself.
  React.useEffect(() => {
    if (failed !== "other") return
    addEventListener("online", retry)
    return () => removeEventListener("online", retry)
  }, [failed, retry])
  if (!failed)
    return (
      <div role="status" className={cn("flex size-full items-center justify-center gap-2 bg-muted/50 text-muted-foreground", part === "app" && "items-start pt-20", className)}>
        <Spinner aria-hidden role={undefined} />
        {t.coming}
      </div>
    )
  const isNew = failed === "new"
  return (
    <Empty variant="muted" role="alert" className={cn("size-full", part === "app" && TOP, className)} data-not-here={part}>
      <EmptyHeader>
        <EmptyTitle>{isNew ? words.updated : t.failed}</EmptyTitle>
        <EmptyDescription>{isNew ? words.old : (tries && !asking) || failed === "stuck" ? words.still : strings[lang].notLoaded.body}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {failed !== "other" ? (
          <Button variant="outline" onClick={() => location.reload()}>
            {words.reload}
          </Button>
        ) : (
          <Button variant="outline" disabled={asking} focusableWhenDisabled onClick={retry}>
            {asking ? <Spinner /> : null}
            {words.again}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}

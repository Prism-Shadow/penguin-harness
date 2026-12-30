import * as React from "react"
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Spinner, cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

export type Part = "app" | "code" | "page"

/** Stands where a part of a page will be: it is on its way, or it didn't come and can be asked for again. */
export function NotHere({ part, failed, again, className }: { part: Part; failed: boolean; again: () => Promise<unknown>; className?: string }) {
  const { lang } = usePrefs()
  const t = strings[lang].part[part]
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
    if (!failed) return
    addEventListener("online", retry)
    return () => removeEventListener("online", retry)
  }, [failed, retry])
  if (!failed)
    return (
      <div role="status" className={cn("flex size-full items-center justify-center gap-2 bg-muted/50 text-muted-foreground", className)}>
        <Spinner aria-hidden role={undefined} />
        {t.coming}
      </div>
    )
  return (
    <Empty variant="muted" role="alert" className={cn("size-full", className)} data-not-here={part}>
      <EmptyHeader>
        <EmptyTitle>{t.failed}</EmptyTitle>
        <EmptyDescription>{tries && !asking ? strings[lang].part.still : strings[lang].notLoaded.body}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" disabled={asking} focusableWhenDisabled onClick={retry}>
          {asking ? <Spinner /> : null}
          {strings[lang].part.again}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

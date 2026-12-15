"use client"

import * as React from "react"
import { OctagonXIcon, RefreshCwIcon, ServerIcon } from "lucide-react"

import { Alert, AlertAction, AlertTitle, Button, cn, Spinner, Status } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

// The machine name with non-breaking hyphens (U+2011), so it never splits at a line end.
const box = machines.buildBox.name.replaceAll("-", "\u2011")

/** A machine's name after its icon. */
function MachineName({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <ServerIcon aria-hidden="true" className="text-muted-foreground size-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  )
}

const row = cn("flex min-h-9 items-center justify-between gap-3 border-b px-3 py-2 last:border-b-0")

// One line per machine: its icon and name, and what it holds at the row's end. The machine that
// failed to load says so in its own place, with Retry; the others load as usual.
export function PatternDegradedRetry() {
  const [state, setState] = React.useState<"failed" | "retrying" | "loaded">("failed")

  function retry() {
    setState("retrying")
    setTimeout(() => setState("loaded"), 1200)
  }

  return (
    <div className="w-full max-w-sm overflow-hidden rounded-xl border text-sm">
      <div className="flex min-h-10 items-center border-b px-3 py-2 font-medium">Machines</div>
      <ul>
        <li className={row}>
          <MachineName>This machine</MachineName>
          <span className="text-muted-foreground shrink-0 tabular-nums">{`${machines.local.sessions} sessions`}</span>
        </li>
        {state === "loaded" ? (
          <li className={row}>
            <MachineName>build-box-02</MachineName>
            <span className="text-muted-foreground shrink-0 tabular-nums">{`${machines.buildBox.sessions} sessions`}</span>
          </li>
        ) : (
          <li className="flex flex-col gap-2 border-b px-3 py-2">
            <MachineName>build-box-02</MachineName>
            <Alert variant="destructive" className="py-2">
              <OctagonXIcon />
              <AlertTitle className="font-normal break-keep">{`Couldn’t load the sessions on ${box}.`}</AlertTitle>
              <AlertAction>
                <Button size="xs" variant="outline" onClick={retry} disabled={state === "retrying"}>
                  {state === "retrying" ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          </li>
        )}
        <li className={row}>
          <MachineName>gpu-runner</MachineName>
          <Status status="stopped" className="text-muted-foreground shrink-0">
            Offline
          </Status>
        </li>
      </ul>
    </div>
  )
}

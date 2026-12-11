"use client"

import * as React from "react"
import { RefreshCwIcon, OctagonXIcon } from "lucide-react"

import { Alert, AlertAction, AlertTitle, Button, Item, ItemContent, ItemDescription, ItemGroup, ItemTitle, Spinner, Status } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

// The machine name with non-breaking hyphens (U+2011), so it never splits at a line end.
const box = machines.buildBox.name.replaceAll("-", "\u2011")

export function PatternDegradedRetry() {
  const [state, setState] = React.useState<"failed" | "retrying" | "loaded">("failed")

  function retry() {
    setState("retrying")
    setTimeout(() => setState("loaded"), 1200)
  }

  return (
    <ItemGroup className="w-full max-w-sm rounded-xl border">
      <Item size="sm">
        <ItemContent>
          <ItemTitle>This Mac</ItemTitle>
          <ItemDescription>{`${machines.local.sessions} sessions`}</ItemDescription>
        </ItemContent>
      </Item>
      <Item size="sm" className="flex-col items-stretch">
        <ItemContent>
          <ItemTitle>build-box-02</ItemTitle>
          {state === "loaded" ? <ItemDescription>{`${machines.buildBox.sessions} sessions`}</ItemDescription> : null}
        </ItemContent>
        {state !== "loaded" ? (
          <Alert variant="destructive">
            <OctagonXIcon />
            <AlertTitle className="font-normal">{`Couldn’t load the sessions on ${box}.`}</AlertTitle>
            <AlertAction>
              <Button size="xs" variant="outline" onClick={retry} disabled={state === "retrying"}>
                {state === "retrying" ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : null}
      </Item>
      <Item size="sm">
        <ItemContent>
          <ItemTitle>gpu-runner</ItemTitle>
          <Status status="stopped" className="text-muted-foreground text-sm">
            Offline
          </Status>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}

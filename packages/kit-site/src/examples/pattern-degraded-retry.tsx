"use client"

import * as React from "react"
import { RefreshCwIcon, OctagonXIcon } from "lucide-react"

import { Alert, AlertAction, AlertTitle, Button, Item, ItemContent, ItemDescription, ItemGroup, ItemTitle, Spinner } from "@prismshadow/penguin-kit"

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
          <ItemTitle>macbook-pro</ItemTitle>
          <ItemDescription>3 sessions</ItemDescription>
        </ItemContent>
      </Item>
      <Item size="sm" className="flex-col items-stretch">
        <ItemContent>
          <ItemTitle>mac-mini</ItemTitle>
          {state === "loaded" ? <ItemDescription>2 sessions</ItemDescription> : null}
        </ItemContent>
        {state !== "loaded" ? (
          <Alert variant="destructive">
            <OctagonXIcon />
            <AlertTitle className="font-normal">Couldn’t load the sessions on mac-mini.</AlertTitle>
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
          <ItemDescription>1 session</ItemDescription>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}

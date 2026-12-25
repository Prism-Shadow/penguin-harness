"use client"

import * as React from "react"
import { OctagonXIcon, RefreshCwIcon, ServerIcon } from "lucide-react"

import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
  Status,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

// The machine name with non-breaking hyphens (U+2011), so it never splits at a line end.
const box = machines.buildBox.name.replaceAll("-", "\u2011")

/** A machine: its icon and name, and what it holds at the row's end. */
function Machine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Item size="sm">
      <ItemMedia variant="icon">
        <ServerIcon />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
      </ItemContent>
      <ItemContent className="flex-none text-muted-foreground">{children}</ItemContent>
    </Item>
  )
}

// The machine that failed to load says so in its own place, with Retry; the others load as usual.
export function PatternDegradedRetry() {
  const [state, setState] = React.useState<"failed" | "retrying" | "loaded">("failed")

  function retry() {
    setState("retrying")
    setTimeout(() => setState("loaded"), 1200)
  }

  return (
    <Section className="w-full max-w-sm">
      <SectionHeader>
        <SectionTitle>Machines</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <ItemGroup className="gap-0">
          <Machine label="This machine">{`${machines.local.sessions} chats`}</Machine>
          {state === "loaded" ? (
            <Machine label="build-box-02">{`${machines.buildBox.sessions} chats`}</Machine>
          ) : (
            <Alert variant="destructive">
              <OctagonXIcon />
              <AlertTitle className="break-keep">{`Couldn’t load the chats on ${box}.`}</AlertTitle>
              <AlertAction>
                <Button size="xs" variant="outline" onClick={retry} disabled={state === "retrying"}>
                  {state === "retrying" ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          )}
          <Machine label="gpu-runner">
            <Status status="stopped">Offline</Status>
          </Machine>
        </ItemGroup>
      </SectionContent>
    </Section>
  )
}

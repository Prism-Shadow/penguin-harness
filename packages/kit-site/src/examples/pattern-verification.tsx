"use client"

import { CircleDashedIcon, CircleSlashIcon } from "lucide-react"

import {
  Button,
  Tool,
  ToolHeader,
  ToolMeta,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

// The checks it ran are tool calls: the name, the command, and the result in the figure column.
const checks = [
  { command: tokenRefresh.testCommand, result: `${tokenRefresh.tests} passed` },
  { command: "tsc --noEmit", result: "no errors" },
]

// What it took on trust or left out are claims, one line of prose each.
const claims = [
  {
    title: "Assumed",
    icon: <CircleDashedIcon />,
    lines: [
      <>
        Sessions are stored in Redis in production, per <code className="font-mono">.env.example</code>
      </>,
    ],
  },
  {
    title: "Skipped",
    icon: <CircleSlashIcon />,
    lines: [<>The end-to-end tests: no browser on this machine</>],
  },
]

// The end of an agent's turn: what was checked and how, what was assumed, what was skipped, and
// the skipped check as the next step.
export function PatternVerification() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 text-sm">
      <p>The refresh now starts 30 seconds before the token expires.</p>
      <section className="flex flex-col gap-1.5">
        <h4 className="text-xs font-medium">Verified</h4>
        <Trace className="gap-1.5">
          {checks.map((check) => (
            <Tool key={check.command} state="output-available">
              <ToolHeader>
                <ToolTitle>Ran</ToolTitle>
                <ToolTarget code>{check.command}</ToolTarget>
                <ToolMeta>{check.result}</ToolMeta>
              </ToolHeader>
            </Tool>
          ))}
        </Trace>
      </section>
      {claims.map((group) => (
        <section key={group.title} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium">{group.title}</h4>
          <Trace className="gap-1.5">
            {group.lines.map((line, i) => (
              <TraceLine key={i}>
                <TraceIcon>{group.icon}</TraceIcon>
                <TraceTitle className="whitespace-normal">{line}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        </section>
      ))}
      <Button variant="outline" size="sm" className="self-start rounded-full px-3 text-sm">
        Run the end-to-end tests
      </Button>
    </div>
  )
}

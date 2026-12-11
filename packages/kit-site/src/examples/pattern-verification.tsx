"use client"

import { CircleCheckIcon, CircleDashedIcon, CircleSlashIcon } from "lucide-react"

import { Button, Trace, TraceIcon, TraceLine, TraceTitle } from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

const groups = [
  {
    title: "Verified",
    icon: <CircleCheckIcon className="text-success" />,
    lines: [
      <>
        Ran <code className="font-mono">{tokenRefresh.testCommand}</code>
        {`: ${tokenRefresh.tests} passed`}
      </>,
      <>
        Ran <code className="font-mono">tsc --noEmit</code>: no errors
      </>,
    ],
  },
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
      {groups.map((group) => (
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

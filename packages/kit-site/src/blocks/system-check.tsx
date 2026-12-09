import {
  CheckIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  MinusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react"

import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A system check: what an agent needs on this machine, one row each, with the fix beside it and the tool's own output folded under Details.",
    zh: "系统检查：Agent 在这台机器上需要的条件，每项一行，修复操作在旁边，工具原始输出折叠在「详情」里。",
  },
  category: "lists",
  featured: true,
  height: 640,
  replaces: "PenguinHarness Checklist",
} as const

type State = "ok" | "action" | "unknown" | "na"

/** Each state has its own shape, so the states part without color; the tooltip names it. */
const marks: Record<State, { icon: typeof CheckIcon; label: string; className: string }> = {
  ok: { icon: CheckIcon, label: "Holds", className: "text-success" },
  action: { icon: TriangleAlertIcon, label: "Needs you", className: "text-warning" },
  unknown: { icon: CircleHelpIcon, label: "Could not tell yet", className: "text-muted-foreground" },
  na: { icon: MinusIcon, label: "Does not apply here", className: "text-muted-foreground" },
}

const checks: { state: State; title: string; finding: string; action?: string; details?: string }[] = [
  { state: "ok", title: "Git", finding: "git 2.47.1 at /usr/bin/git" },
  { state: "ok", title: "Node.js", finding: "v24.11.0, managed by the app" },
  {
    state: "action",
    title: "Accessibility",
    finding: "Computer use needs Accessibility access to click and type.",
    action: "Open System Settings",
    details: "tccutil: kTCCServiceAccessibility = denied\nbundle: ooo.penguin.harness\nchecked: 2026-12-09T09:41:12Z",
  },
  {
    state: "action",
    title: "Disk space",
    finding: "3.1 GB free on Macintosh HD; sessions pause below 2 GB.",
    action: "Review cleanup",
  },
  {
    state: "unknown",
    title: "Docker",
    finding: "The daemon did not answer within 5 seconds.",
    action: "Check again",
    details: "docker version --format '{{.Server.Version}}'\nCannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?",
  },
  { state: "na", title: "GPU drivers", finding: "Only needed for local models, which are off." },
]

export default function SystemCheck() {
  const waiting = checks.filter((c) => c.state === "action").length
  return (
    <main className="flex min-h-svh items-start justify-center p-4 sm:p-10">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>
            <h1>System check</h1>
          </CardTitle>
          <CardDescription>
            {waiting} of {checks.length} need you before agents can use this Mac.
          </CardDescription>
          <CardAction>
            <Button variant="outline" size="sm">
              <RefreshCwIcon />
              Run again
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ItemGroup aria-label="Checks">
            {checks.map((c, i) => {
              const mark = marks[c.state]
              return (
                <div key={c.title}>
                  {i > 0 ? <ItemSeparator /> : null}
                  <Collapsible>
                    <Item size="sm" className="flex-wrap px-0 sm:flex-nowrap">
                      <ItemMedia>
                        <Tooltip>
                          <TooltipTrigger
                            render={<span role="img" aria-label={mark.label} className={cn("flex [&_svg]:size-4", mark.className)} />}
                          >
                            <mark.icon />
                          </TooltipTrigger>
                          <TooltipContent>{mark.label}</TooltipContent>
                        </Tooltip>
                      </ItemMedia>
                      <ItemContent className="min-w-0">
                        <ItemTitle>{c.title}</ItemTitle>
                        <ItemDescription>{c.finding}</ItemDescription>
                      </ItemContent>
                      {c.action || c.details ? (
                        <ItemActions className="max-sm:basis-full max-sm:pl-7">
                          {c.details ? (
                            <CollapsibleTrigger
                              render={<Button variant="ghost" size="sm" className="group" aria-label={`Details: ${c.title}`} />}
                            >
                              Details
                              <ChevronDownIcon className="transition-transform group-data-[panel-open]:rotate-180" />
                            </CollapsibleTrigger>
                          ) : null}
                          {c.action ? (
                            <Button variant="outline" size="sm">
                              {c.action}
                            </Button>
                          ) : null}
                        </ItemActions>
                      ) : null}
                    </Item>
                    {c.details ? (
                      <CollapsibleContent>
                        <pre className="bg-code text-code-foreground mb-3 ml-7 overflow-x-auto rounded-lg p-3 font-mono text-xs leading-relaxed">
                          {c.details}
                        </pre>
                      </CollapsibleContent>
                    ) : null}
                  </Collapsible>
                </div>
              )
            })}
          </ItemGroup>
        </CardContent>
      </Card>
    </main>
  )
}

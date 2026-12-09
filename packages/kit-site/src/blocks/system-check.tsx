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
  useKitLocale,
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

type Check = { state: State; title: string; finding: string; action?: string; details?: string }

const accessibilityDetails = "tccutil: kTCCServiceAccessibility = denied\nbundle: ooo.penguin.harness\nchecked: 2026-12-09T09:41:12Z"
const dockerDetails =
  "docker version --format '{{.Server.Version}}'\nCannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"

const copy = {
  en: {
    title: "System check",
    lead: (n: number, of: number) => `${n} of ${of} need you before agents can use this Mac.`,
    again: "Run again",
    list: "Checks",
    details: "Details",
    detailsOf: (title: string) => `Details: ${title}`,
    marks: { ok: "Holds", action: "Needs you", unknown: "Could not tell yet", na: "Does not apply here" } as Record<State, string>,
    checks: [
      { state: "ok", title: "Git", finding: "git 2.47.1 at /usr/bin/git" },
      { state: "ok", title: "Node.js", finding: "v24.11.0, managed by the app" },
      {
        state: "action",
        title: "Accessibility",
        finding: "Computer use needs Accessibility access to click and type.",
        action: "Open System Settings",
        details: accessibilityDetails,
      },
      { state: "action", title: "Disk space", finding: "3.1 GB free on Macintosh HD; sessions pause below 2 GB.", action: "Review cleanup" },
      { state: "unknown", title: "Docker", finding: "The daemon did not answer within 5 seconds.", action: "Check again", details: dockerDetails },
      { state: "na", title: "GPU drivers", finding: "Only needed for local models, which are off." },
    ] as Check[],
  },
  zh: {
    title: "系统检查",
    lead: (n: number, of: number) => `${of} 项中有 ${n} 项需要你处理，智能体才能使用这台 Mac。`,
    again: "重新检查",
    list: "检查项",
    details: "详情",
    detailsOf: (title: string) => `详情：${title}`,
    marks: { ok: "正常", action: "需要你处理", unknown: "暂时无法判断", na: "这里不适用" } as Record<State, string>,
    checks: [
      { state: "ok", title: "Git", finding: "git 2.47.1，位于 /usr/bin/git" },
      { state: "ok", title: "Node.js", finding: "v24.11.0，由应用管理" },
      {
        state: "action",
        title: "辅助功能",
        finding: "电脑操控需要辅助功能权限才能点击和输入。",
        action: "打开系统设置",
        details: accessibilityDetails,
      },
      { state: "action", title: "磁盘空间", finding: "Macintosh HD 剩余 3.1 GB；低于 2 GB 时会话会暂停。", action: "查看清理项" },
      { state: "unknown", title: "Docker", finding: "守护进程 5 秒内没有响应。", action: "再查一次", details: dockerDetails },
      { state: "na", title: "GPU 驱动", finding: "只有本地模型需要，目前未启用。" },
    ] as Check[],
  },
}

/** Each state has its own shape, so the states part without color; the tooltip names it. */
const marks: Record<State, { icon: typeof CheckIcon; className: string }> = {
  ok: { icon: CheckIcon, className: "text-success" },
  action: { icon: TriangleAlertIcon, className: "text-warning" },
  unknown: { icon: CircleHelpIcon, className: "text-muted-foreground" },
  na: { icon: MinusIcon, className: "text-muted-foreground" },
}

export default function SystemCheck() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const checks = t.checks
  const waiting = checks.filter((c) => c.state === "action").length
  return (
    <main className="flex min-h-svh items-start justify-center p-4 sm:p-10">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>
            <h1>{t.title}</h1>
          </CardTitle>
          <CardDescription>
            {t.lead(waiting, checks.length)}
          </CardDescription>
          <CardAction>
            <Button variant="outline" size="sm">
              <RefreshCwIcon />
              {t.again}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ItemGroup aria-label={t.list}>
            {checks.map((c, i) => {
              const mark = { ...marks[c.state], label: t.marks[c.state] }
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
                              render={<Button variant="ghost" size="sm" className="group" aria-label={t.detailsOf(c.title)} />}
                            >
                              {t.details}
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

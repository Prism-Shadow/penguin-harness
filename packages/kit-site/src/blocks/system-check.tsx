import * as React from "react"
import { RefreshCwIcon } from "lucide-react"

import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "System check with a fix on each row",
    zh: "每行带修复操作的系统检查",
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
    lead: (n: number, of: number) => `${n} of ${of} need you before agents can use this machine.`,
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
    lead: (n: number, of: number) => `${of} 项中有 ${n} 项需要你处理，Agent 才能使用本机。`,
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

// What needs the person comes first; the state is the heading over its checks.
const order: State[] = ["action", "unknown", "ok", "na"]

export default function SystemCheck() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const waiting = t.checks.filter((c) => c.state === "action").length
  return (
    <PageFrame>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{t.title}</PageHeaderTitle>
          <PageHeaderDescription>{t.lead(waiting, t.checks.length)}</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="outline">
            <RefreshCwIcon />
            {t.again}
          </Button>
        </PageHeaderActions>
      </PageHeader>
      <div className="flex flex-col gap-8">
        {order.map((state) => (
          <Section key={state}>
            <SectionHeader>
              <SectionTitle>{t.marks[state]}</SectionTitle>
            </SectionHeader>
            <SectionContent>
              {/* Out by a row's own padding, so that names stand under the title. */}
              <div className="-mx-3">
                <ItemGroup>
                  {t.checks
                    .filter((c) => c.state === state)
                    .map((c, i) => (
                      <React.Fragment key={c.title}>
                        {i > 0 ? <ItemSeparator /> : null}
                        <CheckRow check={c} />
                      </React.Fragment>
                    ))}
                </ItemGroup>
              </div>
            </SectionContent>
          </Section>
        ))}
      </div>
    </PageFrame>
  )
}

function CheckRow({ check }: { check: Check }) {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <Collapsible>
      <Item>
        <ItemContent>
          <ItemTitle>{check.title}</ItemTitle>
          <ItemDescription>{check.finding}</ItemDescription>
        </ItemContent>
        <ItemActions>
          {check.details ? (
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" aria-label={t.detailsOf(check.title)} />}>
              {t.details}
            </CollapsibleTrigger>
          ) : null}
          {check.action ? (
            <Button variant="outline" size="sm">
              {check.action}
            </Button>
          ) : null}
        </ItemActions>
      </Item>
      {check.details ? (
        <CollapsibleContent>
          <div className="px-3 pb-3">
            <CodeBlock size="sm">
              <CodeBlockContent wrap>{check.details}</CodeBlockContent>
            </CodeBlock>
          </div>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  )
}

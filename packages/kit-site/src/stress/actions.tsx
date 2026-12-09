import { ArchiveIcon, CheckIcon, CircleStopIcon, Loader2Icon, PlusIcon, SettingsIcon, TrashIcon } from "lucide-react"
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
  Badge,
  Button,
} from "@prismshadow/penguin-kit"

import { Row, Section, type StressMeta, StressPage, useFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Actions and identity", zh: "操作与身份" },
  covers: ["button", "badge", "avatar"],
}

const normal = {
  en: {
    sections: { buttons: "Buttons", narrow: "Buttons in a narrow column", badges: "Badges", avatars: "Avatars" },
    variants: "Variants",
    sizes: "Sizes",
    states: "States",
    newSession: "New session",
    allow: "Allow once",
    deny: "Deny",
    stop: "Stop session",
    archive: "Archive",
    viewDiff: "View diff",
    delete: "Delete machine",
    connecting: "Connecting…",
    approve: "Approve",
    settings: "Settings",
    narrowActions: ["Allow once", "Always allow in this project", "Deny"],
    statuses: [
      { label: "Running", variant: "info" },
      { label: "Waiting for approval", variant: "warning" },
      { label: "Done", variant: "success" },
      { label: "Failed", variant: "destructive" },
      { label: "Offline", variant: "secondary" },
      { label: "Opus 5.5", variant: "outline" },
      { label: "Beta", variant: "default" },
      { label: "Local", variant: "ghost" },
    ],
    counts: [3, 12, 128],
    people: [
      { name: "Lena Park", initials: "LP", online: true },
      { name: "Wei Chen", initials: "WC", online: false },
      { name: "Sam Ortiz", initials: "SO", online: true },
    ],
    more: 4,
    roleLine: "3 people in this workspace",
  },
  zh: {
    sections: { buttons: "按钮", narrow: "窄栏里的按钮", badges: "徽标", avatars: "头像" },
    variants: "变体",
    sizes: "尺寸",
    states: "状态",
    newSession: "新建会话",
    allow: "仅本次允许",
    deny: "拒绝",
    stop: "停止会话",
    archive: "归档",
    viewDiff: "查看改动",
    delete: "删除机器",
    connecting: "正在连接…",
    approve: "批准",
    settings: "设置",
    narrowActions: ["仅本次允许", "在此项目中始终允许", "拒绝"],
    statuses: [
      { label: "运行中", variant: "info" },
      { label: "等待批准", variant: "warning" },
      { label: "已完成", variant: "success" },
      { label: "失败", variant: "destructive" },
      { label: "离线", variant: "secondary" },
      { label: "Opus 5.5", variant: "outline" },
      { label: "测试版", variant: "default" },
      { label: "本机", variant: "ghost" },
    ],
    counts: [3, 12, 128],
    people: [
      { name: "林晓", initials: "林", online: true },
      { name: "陈伟", initials: "陈", online: false },
      { name: "Sam Ortiz", initials: "SO", online: true },
    ],
    more: 4,
    roleLine: "此工作区有 3 位成员",
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    newSession: "Start a new session on build-box-02 with Claude Opus 5.5",
    allow: "Allow once and don't ask again for the rest of this session",
    deny: "No",
    stop: "Stop all 1,234,567 queued tool calls",
    archive: "🗄️ Archive",
    viewDiff: "View diff of packages/kit/src/components/sidebar.tsx",
    delete: "Delete bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    connecting: "Connecting to gpu-runner-eu-central-1-spot-instance-7f3a9c…",
    approve: "OK",
    narrowActions: [
      "Allow once",
      "Always allow pnpm --filter @prismshadow/penguin-kit test in this project",
      "Deny and tell the agent why",
    ],
    statuses: [
      { label: "Running for 1,234,567 seconds", variant: "info" },
      { label: "Waiting for approval from bartholomew.fitzgerald@northwind-industries-holdings.example.com", variant: "warning" },
      { label: "✓", variant: "success" },
      { label: "Failed: ENOENT /Users/aleksandra/Developer/penguin-harness/node_modules/.pnpm/@base-ui+react@1.6.0/index.js", variant: "destructive" },
      { label: "", variant: "secondary" },
      { label: "claude-opus-5-5-20261201-preview-extended-thinking", variant: "outline" },
      { label: "🔥 Hot", variant: "default" },
      { label: "本机 Local", variant: "ghost" },
    ],
    counts: [0, 1, 1234567],
    people: [
      { name: "Aleksandra Wiśniewska-Kowalczyk", initials: "AW", online: true },
      { name: "Jo", initials: "J", online: false },
      { name: "🐧 Penguin Bot", initials: "🐧", online: true },
    ],
    more: 1234564,
    roleLine: "1,234,567 people in Northwind Industries Holdings (EMEA, APAC and Americas)",
  },
  zh: {
    ...normal.zh,
    newSession: "在 build-box-02 上用 Claude Opus 5.5 新建会话",
    allow: "仅本次允许，并在本会话剩余时间内不再询问",
    deny: "否",
    stop: "停止全部 1,234,567 个排队中的工具调用",
    archive: "🗄️ 归档",
    viewDiff: "查看 packages/kit/src/components/sidebar.tsx 的改动",
    delete: "删除 bartholomew.fitzgerald@northwind-industries-holdings.example.com",
    connecting: "正在连接 gpu-runner-eu-central-1-spot-instance-7f3a9c…",
    approve: "好",
    narrowActions: ["仅本次允许", "在此项目中始终允许运行 pnpm --filter @prismshadow/penguin-kit test", "拒绝并告诉 Agent 原因"],
    statuses: [
      { label: "已运行 1,234,567 秒", variant: "info" },
      { label: "等待 bartholomew.fitzgerald@northwind-industries-holdings.example.com 批准", variant: "warning" },
      { label: "✓", variant: "success" },
      { label: "失败：ENOENT /Users/aleksandra/Developer/penguin-harness/node_modules/.pnpm/@base-ui+react@1.6.0/index.js", variant: "destructive" },
      { label: "", variant: "secondary" },
      { label: "claude-opus-5-5-20261201-preview-extended-thinking", variant: "outline" },
      { label: "🔥 热门", variant: "default" },
      { label: "本机 Local", variant: "ghost" },
    ],
    counts: [0, 1, 1234567],
    people: [
      { name: "欧阳娜娜·Wiśniewska-Kowalczyk", initials: "欧", online: true },
      { name: "乔", initials: "乔", online: false },
      { name: "🐧 企鹅助手", initials: "🐧", online: true },
    ],
    more: 1234564,
    roleLine: "Northwind Industries Holdings（欧洲、亚太和美洲区）共有 1,234,567 位成员",
  },
}

type BadgeVariant = "default" | "secondary" | "destructive" | "success" | "warning" | "info" | "outline" | "ghost"

export default function ActionsStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  const fmt = useFormat()
  return (
    <StressPage name="actions" meta={meta}>
      <Section id="buttons" title={c.sections.buttons}>
        <div className="flex flex-col gap-6">
          <Row label={c.variants}>
            <Button>
              <PlusIcon />
              {c.newSession}
            </Button>
            <Button variant="outline">{c.allow}</Button>
            <Button variant="secondary">{c.viewDiff}</Button>
            <Button variant="ghost">
              <ArchiveIcon />
              {c.archive}
            </Button>
            <Button variant="destructive">
              <TrashIcon />
              {c.delete}
            </Button>
            <Button variant="link">{c.deny}</Button>
          </Row>
          <Row label={c.sizes}>
            <Button size="xs">{c.approve}</Button>
            <Button size="sm">{c.approve}</Button>
            <Button>{c.approve}</Button>
            <Button size="lg">{c.approve}</Button>
            <Button size="icon-xs" variant="outline" aria-label={c.settings}>
              <SettingsIcon />
            </Button>
            <Button size="icon-sm" variant="outline" aria-label={c.settings}>
              <SettingsIcon />
            </Button>
            <Button size="icon" variant="outline" aria-label={c.settings}>
              <SettingsIcon />
            </Button>
            <Button size="icon-lg" variant="outline" aria-label={c.settings}>
              <SettingsIcon />
            </Button>
          </Row>
          <Row label={c.states}>
            <Button disabled>
              <Loader2Icon className="animate-spin" />
              {c.connecting}
            </Button>
            <Button variant="outline" disabled>
              <CheckIcon />
              {c.approve}
            </Button>
            <Button variant="destructive" size="sm">
              <CircleStopIcon />
              {c.stop}
            </Button>
          </Row>
        </div>
      </Section>

      <Section id="narrow" title={c.sections.narrow}>
        <div className="flex flex-wrap gap-6">
          <div className="flex w-56 flex-col gap-2 rounded-lg border p-3">
            {c.narrowActions.map((a, i) => (
              <Button key={i} variant={i === 0 ? "default" : "outline"} className="w-full">
                {a}
              </Button>
            ))}
          </div>
          <div className="flex w-72 flex-wrap content-start items-center justify-end gap-2 self-start rounded-lg border p-3">
            <Button variant="outline" size="sm">
              {c.deny}
            </Button>
            <Button size="sm">{c.allow}</Button>
          </div>
        </div>
      </Section>

      <Section id="badges" title={c.sections.badges}>
        <div className="flex flex-col gap-6">
          <Row>
            {/* An empty Badge still renders (shadcn's status dot is one), so a status with no
                label is left out here rather than shown as a blank chip. */}
            {c.statuses
              .filter((s) => s.label)
              .map((s, i) => (
                <Badge key={i} variant={s.variant as BadgeVariant}>
                  {s.label}
                </Badge>
              ))}
          </Row>
          <Row>
            {c.counts.map((n, i) => (
              <Badge key={i} variant="secondary">
                {fmt(n)}
              </Badge>
            ))}
          </Row>
          <div className="flex w-64 items-center gap-2 rounded-lg border p-3">
            <span className="min-w-16 flex-1 truncate text-sm" title={c.people[0].name}>{c.people[0].name}</span>
            <Badge variant={c.statuses[1].variant as BadgeVariant} className="min-w-0 shrink">{c.statuses[1].label}</Badge>
          </div>
        </div>
      </Section>

      <Section id="avatars" title={c.sections.avatars}>
        <div className="flex flex-col gap-6">
          <Row>
            {c.people.map((p, i) => (
              <div key={i} className="flex max-w-64 min-w-0 items-center gap-2">
                <Avatar>
                  <AvatarImage src={i === 0 ? "/missing-avatar.png" : undefined} alt={p.name} />
                  <AvatarFallback>{p.initials}</AvatarFallback>
                  <AvatarBadge className={p.online ? "bg-success" : "bg-muted-foreground"} />
                </Avatar>
                <span className="min-w-0 text-sm">{p.name}</span>
              </div>
            ))}
          </Row>
          <Row>
            <Avatar size="sm">
              <AvatarFallback>{c.people[0].initials}</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>{c.people[1].initials}</AvatarFallback>
            </Avatar>
            <Avatar size="lg">
              <AvatarFallback>{c.people[2].initials}</AvatarFallback>
            </Avatar>
          </Row>
          <div className="flex flex-col gap-2">
            <AvatarGroup>
              {c.people.map((p, i) => (
                <Avatar key={i}>
                  <AvatarFallback>{p.initials}</AvatarFallback>
                </Avatar>
              ))}
              <AvatarGroupCount>+{fmt(c.more)}</AvatarGroupCount>
            </AvatarGroup>
            <span className="text-muted-foreground text-sm">{c.roleLine}</span>
          </div>
        </div>
      </Section>
    </StressPage>
  )
}

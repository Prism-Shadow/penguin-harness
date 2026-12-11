import * as React from "react"
// The sidebar section is PenguinHarness's own sidebar: Kubai icons through NavIcon, destinations in colour and controls in line.
import {
  BotIcon,
  FolderIcon,
  MessageCircleIcon,
  ServerIcon,
  SettingsIcon,
} from "kubai-icons-react"
import {
  PlusIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbTrail,
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarProvider,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useCompactFormat, useFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Navigation", zh: "导航" },
  covers: ["tabs", "breadcrumb", "pagination", "sidebar", "accordion"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"

const normal = {
  en: {
    sections: { tabs: "Tabs", breadcrumb: "Breadcrumb", pagination: "Pagination", sidebar: "Sidebar", accordion: "Accordion" },
    tabs: [
      { value: "transcript", label: "Transcript", count: 0 },
      { value: "changes", label: "Changes", count: 4 },
      { value: "terminal", label: "Terminal", count: 0 },
      { value: "usage", label: "Usage", count: 0 },
    ],
    tabBody: "The agent edited 3 files and is waiting for you to approve a push.",
    crumbs: ["Projects", "penguin-harness", "Sessions"],
    current: "Fix flaky e2e in session list",
    page: 5,
    pages: 15,
    previous: "Previous",
    next: "Next",
    summary: (from: string, to: string, total: string) => `Showing ${from}–${to} of ${total} sessions`,
    total: 287,
    sidebar: {
      workspace: "Penguin Labs",
      plan: "Team",
      newSession: "New session",
      sessionsLabel: "Sessions",
      sessions: [
        { title: "Migrate settings forms to Field", badge: 0 },
        { title: "Fix flaky e2e in session list", badge: 2 },
        { title: "Draft release notes for 0.3", badge: 0 },
      ],
      projectsLabel: "Projects",
      projects: ["penguin-harness", "theme-pack", "docs"],
      machines: "Machines",
      settings: "Settings",
      user: "Lena Park",
      main: "Session transcript",
    },
    faq: [
      { q: "Why is this session waiting?", a: "The agent asked to run a shell command. Allow it once, always allow it in this project, or deny it." },
      { q: "Where does the session run?", a: "On build-box-02 over SSH. The working directory is ~/Developer/penguin-harness." },
      { q: "Can I change the model mid-session?", a: "Yes. The next turn uses the new model; earlier turns keep theirs." },
    ],
  },
  zh: {
    sections: { tabs: "标签页", breadcrumb: "面包屑", pagination: "分页", sidebar: "侧边栏", accordion: "折叠面板" },
    tabs: [
      { value: "transcript", label: "对话记录", count: 0 },
      { value: "changes", label: "改动", count: 4 },
      { value: "terminal", label: "终端", count: 0 },
      { value: "usage", label: "用量", count: 0 },
    ],
    tabBody: "Agent 编辑了 3 个文件，正在等你批准一次推送。",
    crumbs: ["项目", "penguin-harness", "会话"],
    current: "修复会话列表中不稳定的 e2e 测试",
    page: 5,
    pages: 15,
    previous: "上一页",
    next: "下一页",
    summary: (from: string, to: string, total: string) => `第 ${from}–${to} 个，共 ${total} 个会话`,
    total: 287,
    sidebar: {
      workspace: "企鹅实验室",
      plan: "团队版",
      newSession: "新建会话",
      sessionsLabel: "会话",
      sessions: [
        { title: "把设置表单迁移到 Field", badge: 0 },
        { title: "修复会话列表中不稳定的 e2e 测试", badge: 2 },
        { title: "起草 0.3 版发布说明", badge: 0 },
      ],
      projectsLabel: "项目",
      projects: ["penguin-harness", "theme-pack", "文档站"],
      machines: "机器",
      settings: "设置",
      user: "林晓",
      main: "会话记录",
    },
    faq: [
      { q: "为什么这个会话在等待？", a: "Agent 请求运行一条 Shell 命令。你可以仅本次允许、在此项目中始终允许，或者拒绝。" },
      { q: "会话在哪里运行？", a: "通过 SSH 在 build-box-02 上运行，工作目录是 ~/Developer/penguin-harness。" },
      { q: "会话进行中可以换模型吗？", a: "可以。下一轮使用新模型，之前的轮次保持原来的模型。" },
    ],
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    tabs: [
      { value: "transcript", label: "Transcript and tool calls", count: 1234567 },
      { value: "changes", label: "Changes", count: 0 },
      { value: "terminal", label: `Terminal on ${LONG_MACHINE}`, count: 1 },
      { value: "usage", label: "💸", count: 0 },
      { value: "x", label: "X", count: 0 },
    ],
    tabBody: "",
    crumbs: ["Northwind Industries Holdings (EMEA, APAC and Americas)", "northwind-industries-holdings-agent-runtime-monorepo-2026", "S"],
    current: `Refactor every settings form in packages/web to use the new Field component on ${LONG_MACHINE}`,
    page: 61728,
    pages: 61729,
    summary: normal.en.summary,
    total: 1234567,
    sidebar: {
      workspace: "Northwind Industries Holdings (EMEA, APAC and Americas)",
      plan: EMAIL,
      newSession: "Start a new session on build-box-02 with Claude Opus 5.5",
      sessionsLabel: "Sessions shared with you by people in Northwind Industries Holdings",
      sessions: [
        { title: `Refactor every settings form in packages/web on ${LONG_MACHINE}`, badge: 1234567 },
        { title: "X", badge: 1 },
        { title: "🐧🐧🐧 Ship it", badge: 0 },
      ],
      projectsLabel: "P",
      projects: ["northwind-industries-holdings-agent-runtime-monorepo-2026", "p", "企鹅 Harness 文档站"],
      machines: "Machines (1,234,567)",
      settings: "Settings",
      user: "Aleksandra Wiśniewska-Kowalczyk",
      main: "",
    },
    faq: [
      { q: `Why is ${LONG_MACHINE} waiting for approval from ${EMAIL}?`, a: `Because the agent asked to run pnpm --filter @prismshadow/penguin-kit test -- --update --reporter=verbose --shard=1/1234567 in /Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo.` },
      { q: "?", a: "" },
      { q: "🤔 Can I change the model mid-session (Claude Opus 5.5 → claude-opus-5-5-20261201-preview-extended-thinking)?", a: "Yes." },
    ],
  },
  zh: {
    ...normal.zh,
    tabs: [
      { value: "transcript", label: "对话记录与工具调用", count: 1234567 },
      { value: "changes", label: "改动", count: 0 },
      { value: "terminal", label: `${LONG_MACHINE} 上的终端`, count: 1 },
      { value: "usage", label: "💸", count: 0 },
      { value: "x", label: "叉", count: 0 },
    ],
    tabBody: "",
    crumbs: ["Northwind Industries Holdings（欧洲、亚太和美洲区）", "northwind-industries-holdings-agent-runtime-monorepo-2026", "会"],
    current: `在 ${LONG_MACHINE} 上把 packages/web 里的所有设置表单改成新的 Field 组件`,
    page: 61728,
    pages: 61729,
    summary: normal.zh.summary,
    total: 1234567,
    sidebar: {
      workspace: "Northwind Industries Holdings（欧洲、亚太和美洲区）",
      plan: EMAIL,
      newSession: "在 build-box-02 上用 Claude Opus 5.5 新建会话",
      sessionsLabel: "Northwind Industries Holdings 的成员分享给你的会话",
      sessions: [
        { title: `在 ${LONG_MACHINE} 上重构 packages/web 的所有设置表单`, badge: 1234567 },
        { title: "叉", badge: 1 },
        { title: "🐧🐧🐧 发布吧", badge: 0 },
      ],
      projectsLabel: "项",
      projects: ["northwind-industries-holdings-agent-runtime-monorepo-2026", "p", "企鹅 Harness 文档站"],
      machines: "机器（1,234,567）",
      settings: "设置",
      user: "欧阳娜娜·Wiśniewska-Kowalczyk",
      main: "",
    },
    faq: [
      { q: `为什么 ${LONG_MACHINE} 在等 ${EMAIL} 批准？`, a: "因为 Agent 请求在 /Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo 中运行 pnpm --filter @prismshadow/penguin-kit test -- --update --reporter=verbose --shard=1/1234567。" },
      { q: "？", a: "" },
      { q: "🤔 会话进行中可以换模型吗（Claude Opus 5.5 → claude-opus-5-5-20261201-preview-extended-thinking）？", a: "可以。" },
    ],
  },
}


export default function NavigationStress() {
  const { pick, lang, worst: isWorst } = useStress()
  const c = pick(normal, worst)
  const fmt = useFormat()
  const compact = useCompactFormat()
  const s = c.sidebar
  const pageSize = 20
  const from = (c.page - 1) * pageSize + 1
  const to = Math.min(c.page * pageSize, c.total)
  return (
    <StressPage name="navigation" meta={meta}>
      <Section id="tabs" title={c.sections.tabs}>
        <div className="flex flex-col gap-6">
          {(["default", "line"] as const).map((variant) => (
            <Tabs key={variant} defaultValue={c.tabs[0].value}>
              <TabsList variant={variant}>
                {c.tabs.map((t, i) => (
                  <TabsTrigger key={t.value} value={t.value} disabled={i === c.tabs.length - 1}>
                    {t.label}
                    {t.count ? <span className="text-muted-foreground">{fmt(t.count)}</span> : null}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={c.tabs[0].value} className="text-muted-foreground text-sm">
                {c.tabBody}
              </TabsContent>
            </Tabs>
          ))}
        </div>
      </Section>

      <Section id="breadcrumb" title={c.sections.breadcrumb}>
        <div className="flex flex-col gap-4">
          <Breadcrumb>
            <BreadcrumbList>
              {c.crumbs.map((cr, i) => (
                <React.Fragment key={i}>
                  <BreadcrumbItem>
                    <BreadcrumbLink href="#">{cr}</BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                </React.Fragment>
              ))}
              <BreadcrumbItem>
                <BreadcrumbPage>{c.current}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <Breadcrumb aria-label={lang === "zh" ? "面包屑（折叠）" : "Breadcrumb, collapsed"}>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="#">{c.crumbs[0]}</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbEllipsis />
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{c.current}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <BreadcrumbTrail
            aria-label={lang === "zh" ? "面包屑（按宽度折叠）" : "Breadcrumb, folded to fit"}
            items={[...c.crumbs, ...c.crumbs, c.current].map((label, i, all) => ({ label, href: i < all.length - 1 ? "#" : undefined }))}
          />
        </div>
      </Section>

      <Section id="pagination" title={c.sections.pagination}>
        <div className="flex flex-col gap-3">
          <span className="text-muted-foreground text-sm tabular-nums">{c.summary(fmt(from), fmt(to), fmt(c.total))}</span>
          <Pagination>
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious href="#" text={c.previous} />
              </PaginationItem>
              {c.page > 2 ? (
                <>
                  <PaginationItem>
                    <PaginationLink href="#">{fmt(1)}</PaginationLink>
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationEllipsis />
                  </PaginationItem>
                </>
              ) : null}
              <PaginationItem>
                <PaginationLink href="#">{fmt(c.page - 1)}</PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" isActive>
                  {fmt(c.page)}
                </PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#">{fmt(c.page + 1)}</PaginationLink>
              </PaginationItem>
              {c.page + 1 < c.pages ? (
                <PaginationItem>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : null}
              <PaginationItem>
                <PaginationNext href="#" text={c.next} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <Pagination aria-label={c.sections.pagination}>
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious href="#" text={c.previous} />
              </PaginationItem>
              <PaginationItem>
                <PaginationPageField page={c.page} pageCount={c.pages} onPageChange={() => {}} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext href="#" text={c.next} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      </Section>

      <Section id="sidebar" title={c.sections.sidebar} className="p-0 md:p-0">
        <div className="h-[560px] overflow-hidden rounded-xl">
          <SidebarProvider className="h-full min-h-0">
            <Sidebar collapsible="none" className="h-full border-r">
              <SidebarHeader>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton size="lg">
                      <div className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-md">
                        <NavIcon icon={BotIcon} />
                      </div>
                      <div className="grid min-w-0 flex-1 text-left leading-tight">
                        <span className="truncate font-medium">{s.workspace}</span>
                        <span className="text-muted-foreground truncate text-xs">{s.plan}</span>
                      </div>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton variant="outline">
                      <NavIcon icon={PlusIcon} />
                      <span>{s.newSession}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupLabel>{s.sessionsLabel}</SidebarGroupLabel>
                  <SidebarGroupAction aria-label={s.newSession}>
                    <NavIcon icon={PlusIcon} />
                  </SidebarGroupAction>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {s.sessions.map((it, i) => (
                        <SidebarMenuItem key={i}>
                          <SidebarMenuButton isActive={i === 1}>
                            <NavIcon icon={MessageCircleIcon} />
                            <span>{it.title}</span>
                          </SidebarMenuButton>
                          {it.badge ? <SidebarMenuBadge>{compact(it.badge)}</SidebarMenuBadge> : null}
                        </SidebarMenuItem>
                      ))}
                      {isWorst ? null : (
                        <SidebarMenuItem>
                          <SidebarMenuSkeleton showIcon />
                        </SidebarMenuItem>
                      )}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
                <SidebarGroup>
                  <SidebarGroupLabel>{s.projectsLabel}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {s.projects.map((p, i) => (
                        <SidebarMenuItem key={i}>
                          <SidebarMenuButton size="sm">
                            <NavIcon icon={FolderIcon} />
                            <span>{p}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
              <SidebarFooter>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton>
                      <NavIcon icon={ServerIcon} />
                      <span>{s.machines}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton>
                      <NavIcon icon={SettingsIcon} />
                      <span>{s.settings}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton size="lg">
                      <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full text-xs">
                        {[...s.user][0]}
                      </span>
                      <span>{s.user}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarFooter>
            </Sidebar>
            {/* SidebarInset is a <main>; this page already has one, so the inset is a div with its hooks. */}
            <div data-slot="sidebar-inset" className="pk-sidebar-inset relative flex w-full min-w-0 flex-1 flex-col p-6">
              {s.main ? <h3 className="font-heading font-semibold">{s.main}</h3> : null}
            </div>
          </SidebarProvider>
        </div>
      </Section>

      <Section id="accordion" title={c.sections.accordion}>
        <Accordion defaultValue={["0", "1"]} multiple className="max-w-2xl">
          {c.faq.map((f, i) => (
            <AccordionItem key={i} value={String(i)}>
              <AccordionTrigger>{f.q}</AccordionTrigger>
              <AccordionContent>{f.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Section>
    </StressPage>
  )
}

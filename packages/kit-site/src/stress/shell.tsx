// app shell build-out
import * as React from "react"
import {
  BotIcon,
  FileCodeIcon,
  MessageSquareIcon,
  PanelLeftIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
  SparklesIcon,
  TerminalIcon,
} from "lucide-react"
// The shell's sidebar is PenguinHarness's own: Kubai icons through NavIcon, destinations in colour and controls in line, its
// toggles included. The tab bar, title bars and the rest of the page keep Lucide.
import {
  BotIcon as KubaiBotIcon,
  MessageCircleIcon as KubaiMessageCircleIcon,
  ServerIcon as KubaiServerIcon,
  SettingsIcon as KubaiSettingsIcon,
} from "kubai-icons-react"
import {
  PlusIcon as KubaiPlusIcon,
  SidebarIcon as KubaiSidebarIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"
import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  Avatar,
  AvatarFallback,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  FloatingBall,
  FloatingBallTrigger,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelDescription,
  FloatingPanelFooter,
  FloatingPanelHeader,
  FloatingPanelTitle,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
  Section,
  SectionAction,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarResizeHandle,
  SidebarTrigger,
  TabBar,
  TabBarItem,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

import { Row, Section as StressSection, type StressMeta, StressPage, useCompactFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "App shell", zh: "应用框架" },
  covers: ["app-shell", "title-bar", "page-header", "section", "dock", "tab-bar", "floating-panel", "floating-ball"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const PATH = "packages/web/src/features/settings/components/forms/environment-variables-form.tsx"

const normal = {
  en: {
    sections: {
      shell: "App shell",
      titleBar: "Title bar",
      pageHeader: "Page header",
      section: "Section",
      dock: "Dock",
      tabBar: "Tab bar",
      floatingPanel: "Floating panel",
      floatingBall: "Floating ball",
    },
    app: "PenguinHarness",
    nav: ["Sessions", "Agents", "Machines", "Settings"],
    recent: "Recent",
    sessions: [
      { title: "Migrate settings forms to Field", badge: 0 },
      { title: "Fix flaky e2e in session list", badge: 2 },
    ],
    crumbs: ["Sessions", "Fix flaky e2e in session list"],
    newSession: "New session",
    pageTitle: "Agents",
    pageDescription: "2 running",
    entity: "Release notes writer",
    version: "v0.3.1",
    entityDescription: "Drafts release notes from merged pull requests and the changelog.",
    newAgent: "New agent",
    duplicate: "Duplicate",
    sectionTitle: "Environment variables",
    sectionCount: 3,
    sectionDescription: "Passed to every command the agent runs.",
    add: "Add",
    sectionBody: "NODE_ENV, CI, PNPM_HOME",
    tabs: [
      { value: "terminal", label: "Terminal", icon: TerminalIcon },
      { value: "file", label: "README.md", icon: FileCodeIcon },
    ],
    terminal: "$ pnpm test\n✓ 128 passed\nDone in 14.2s",
    tabBar: ["Sessions", "Agents", "Machines", "Settings"],
    tabBadge: 2,
    panelTitle: "Side question",
    panelDescription: "Asked without interrupting the running session.",
    panelBody: "CI runs the suite with four workers, so two tests write to the same fixture directory.",
    send: "Send",
    ball: "Ask the assistant",
  },
  zh: {
    sections: {
      shell: "应用框架",
      titleBar: "标题栏",
      pageHeader: "页头",
      section: "分节",
      dock: "停靠面板",
      tabBar: "底部标签栏",
      floatingPanel: "浮动面板",
      floatingBall: "悬浮球",
    },
    app: "PenguinHarness",
    nav: ["会话", "Agent", "机器", "设置"],
    recent: "最近",
    sessions: [
      { title: "把设置表单迁移到 Field", badge: 0 },
      { title: "修复会话列表里不稳定的端到端测试", badge: 2 },
    ],
    crumbs: ["会话", "修复会话列表里不稳定的端到端测试"],
    newSession: "新建会话",
    pageTitle: "Agent",
    pageDescription: "2 个正在运行",
    entity: "发布说明撰写助手",
    version: "v0.3.1",
    entityDescription: "根据已合并的拉取请求和变更日志起草发布说明。",
    newAgent: "新建 Agent",
    duplicate: "复制",
    sectionTitle: "环境变量",
    sectionCount: 3,
    sectionDescription: "传给 Agent 执行的每条命令。",
    add: "添加",
    sectionBody: "NODE_ENV, CI, PNPM_HOME",
    tabs: [
      { value: "terminal", label: "终端", icon: TerminalIcon },
      { value: "file", label: "README.md", icon: FileCodeIcon },
    ],
    terminal: "$ pnpm test\n✓ 128 个通过\n用时 14.2 秒",
    tabBar: ["会话", "Agent", "机器", "设置"],
    tabBadge: 2,
    panelTitle: "顺便问一句",
    panelDescription: "提问不会打断正在运行的会话。",
    panelBody: "CI 用四个进程并行跑测试，两个测试写入同一个夹具目录。",
    send: "发送",
    ball: "问问助手",
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    app: `PenguinHarness — Northwind Industries Holdings (EMEA, APAC and Americas) on ${LONG_MACHINE}`,
    nav: ["Sessions shared with you by everyone in Northwind", "A", "Machines (1,234,567)", "⚙️"],
    recent: "Sessions you opened in the last thirty days across every workspace",
    sessions: [
      { title: `Refactor every settings form in packages/web on ${LONG_MACHINE}`, badge: 1234567 },
      { title: "X", badge: 1 },
    ],
    crumbs: ["Northwind Industries Holdings (EMEA, APAC and Americas)", `Refactor ${PATH}`],
    newSession: "Start a new session on build-box-02 with Claude Opus 5.5",
    pageTitle: `Agents allowed to run on ${LONG_MACHINE} without asking for approval first`,
    pageDescription: `Every agent here can read and write ${PATH} and run shell commands in the workspace. 🐧🐧🐧`,
    entity: "northwind-industries-holdings-release-notes-writer-with-changelog-and-pr-summaries",
    version: "v0.3.1-rc.12+build.20261209.7f3a9c2b8e1d4f60",
    entityDescription: "",
    newAgent: "Create a new agent from this template",
    duplicate: "Duplicate into another workspace",
    sectionTitle: "Environment variables passed to every command the agent runs on this machine",
    sectionCount: 1234567,
    sectionDescription: PATH,
    add: "Add a variable",
    sectionBody: `NORTHWIND_INDUSTRIES_HOLDINGS_AGENT_RUNTIME_DEPLOYMENT_REGION_OVERRIDE=${LONG_MACHINE}`,
    tabs: [
      { value: "terminal", label: `Terminal on ${LONG_MACHINE}`, icon: TerminalIcon },
      { value: "file", label: PATH, icon: FileCodeIcon },
      { value: "x", label: "X", icon: FileCodeIcon },
      { value: "emoji", label: "🐧", icon: FileCodeIcon },
      { value: "more", label: "environment-variables-form.test.tsx", icon: FileCodeIcon },
    ],
    terminal: `$ ssh ${LONG_MACHINE} pnpm --filter @northwind/agent-runtime test --reporter=verbose --coverage\n✓ 1,234,567 passed`,
    tabBar: ["Sessions shared with you", "A", "Machines and runners", "⚙️"],
    tabBadge: 1234567,
    panelTitle: `Why does the session list test only fail in CI on ${LONG_MACHINE}?`,
    panelDescription: PATH,
    panelBody: `${PATH} `.repeat(12),
    send: "Send to the agent",
    ball: "Ask the assistant about anything on this page",
  },
  zh: {
    ...normal.zh,
    app: `PenguinHarness — 诺斯温德实业控股（欧洲、中东、非洲、亚太及美洲）在 ${LONG_MACHINE}`,
    nav: ["所有人与你共享的会话（诺斯温德实业控股）", "甲", "机器（1,234,567）", "⚙️"],
    recent: "过去三十天里你在所有工作区打开过的会话",
    sessions: [
      { title: `在 ${LONG_MACHINE} 上重构 packages/web 里的每一个设置表单`, badge: 1234567 },
      { title: "甲", badge: 1 },
    ],
    crumbs: ["诺斯温德实业控股（欧洲、中东、非洲、亚太及美洲）", `重构 ${PATH}`],
    newSession: "用 Claude Opus 5.5 在 build-box-02 上开始新会话",
    pageTitle: `无需先请求批准就能在 ${LONG_MACHINE} 上运行的 Agent`,
    pageDescription: `这里的每个 Agent 都能读写 ${PATH}，并在工作区里执行命令。🐧🐧🐧`,
    entity: "诺斯温德实业控股发布说明撰写助手（含变更日志与拉取请求摘要）",
    version: "v0.3.1-rc.12+build.20261209.7f3a9c2b8e1d4f60",
    entityDescription: "",
    newAgent: "用这个模板新建 Agent",
    duplicate: "复制到另一个工作区",
    sectionTitle: "传给 Agent 在这台机器上执行的每条命令的环境变量",
    sectionCount: 1234567,
    sectionDescription: PATH,
    add: "添加变量",
    sectionBody: `NORTHWIND_INDUSTRIES_HOLDINGS_AGENT_RUNTIME_DEPLOYMENT_REGION_OVERRIDE=${LONG_MACHINE}`,
    tabs: [
      { value: "terminal", label: `${LONG_MACHINE} 上的终端`, icon: TerminalIcon },
      { value: "file", label: PATH, icon: FileCodeIcon },
      { value: "x", label: "甲", icon: FileCodeIcon },
      { value: "emoji", label: "🐧", icon: FileCodeIcon },
      { value: "more", label: "环境变量表单的测试文件.test.tsx", icon: FileCodeIcon },
    ],
    terminal: `$ ssh ${LONG_MACHINE} pnpm --filter @northwind/agent-runtime test --reporter=verbose --coverage\n✓ 1,234,567 个通过`,
    tabBar: ["与你共享的会话", "甲", "机器与运行器", "⚙️"],
    tabBadge: 1234567,
    panelTitle: `为什么会话列表的测试只在 ${LONG_MACHINE} 的 CI 上失败？`,
    panelDescription: PATH,
    panelBody: `${PATH} `.repeat(12),
    send: "发给 Agent",
    ball: "就这一页上的任何内容问问助手",
  },
}

const navIcons = [MessageSquareIcon, BotIcon, ServerIcon, SettingsIcon]
const sidebarIcons = [KubaiMessageCircleIcon, KubaiBotIcon, KubaiServerIcon, KubaiSettingsIcon]

export default function ShellStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  const compact = useCompactFormat()
  const [dockValue, setDockValue] = React.useState(c.tabs[0].value)
  return (
    <StressPage name="shell" meta={meta}>
      <StressSection id="shell" title={c.sections.shell} frame height={560}>
        <div className="-m-6">
          <SidebarProvider>
            <AppShell>
              <TitleBar platform="windows">
                <SidebarTrigger className="max-md:hidden">
                  <NavIcon icon={KubaiSidebarIcon} className="pk-rtl-flip" />
                </SidebarTrigger>
                <TitleBarTitle>{c.app}</TitleBarTitle>
                <TitleBarControls>
                  <TitleBarControl action="minimize" />
                  <TitleBarControl action="maximize" />
                  <TitleBarControl action="close" />
                </TitleBarControls>
              </TitleBar>
              <AppShellBody>
                <Sidebar collapsible="icon">
                  <SidebarContent>
                    <SidebarGroup>
                      <Button className="justify-start group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:p-0">
                        <NavIcon icon={KubaiPlusIcon} />
                        <span className="truncate group-data-[collapsible=icon]:hidden">{c.newSession}</span>
                      </Button>
                    </SidebarGroup>
                    <SidebarGroup>
                      <SidebarMenu>
                        {c.nav.map((label, i) => {
                          const Icon = sidebarIcons[i]
                          return (
                            <SidebarMenuItem key={i}>
                              <SidebarMenuButton tooltip={label} isActive={i === 0}>
                                <NavIcon icon={Icon} />
                                <span>{label}</span>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          )
                        })}
                      </SidebarMenu>
                    </SidebarGroup>
                    <SidebarGroup>
                      <SidebarGroupLabel>{c.recent}</SidebarGroupLabel>
                      <SidebarMenu>
                        {c.sessions.map((s, i) => (
                          <SidebarMenuItem key={i}>
                            <SidebarMenuButton tooltip={s.title}>
                              <NavIcon icon={KubaiMessageCircleIcon} />
                              <span>{s.title}</span>
                            </SidebarMenuButton>
                            {s.badge > 0 && <SidebarMenuBadge>{compact(s.badge)}</SidebarMenuBadge>}
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </SidebarGroup>
                  </SidebarContent>
                  <SidebarResizeHandle />
                </Sidebar>
                {/* This page already has a <main>, so the inset renders as a div. */}
                <SidebarInset render={<div />}>
                  <AppShellHeader>
                    <SidebarTrigger className="md:hidden">
                      <NavIcon icon={KubaiSidebarIcon} className="pk-rtl-flip" />
                    </SidebarTrigger>
                    <Breadcrumb className="min-w-0">
                      <BreadcrumbList>
                        <BreadcrumbItem>
                          <BreadcrumbLink href="#">{c.crumbs[0]}</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                          <BreadcrumbPage>{c.crumbs[1]}</BreadcrumbPage>
                        </BreadcrumbItem>
                      </BreadcrumbList>
                    </Breadcrumb>
                  </AppShellHeader>
                  <div className="p-4">
                    <PageHeader>
                      <PageHeaderContent>
                        <PageHeaderTitle>{c.pageTitle}</PageHeaderTitle>
                        <PageHeaderDescription>{c.pageDescription}</PageHeaderDescription>
                      </PageHeaderContent>
                    </PageHeader>
                  </div>
                </SidebarInset>
              </AppShellBody>
            </AppShell>
          </SidebarProvider>
        </div>
      </StressSection>

      <StressSection id="title-bar" title={c.sections.titleBar}>
        <div className="flex flex-col gap-3">
          {(["mac", "windows", "linux"] as const).map((platform) => (
            <div key={platform} className="overflow-hidden rounded-xl border">
              <TitleBar platform={platform}>
                <SidebarTriggerStandIn />
                <TitleBarTitle>{c.app}</TitleBarTitle>
                {platform !== "mac" && (
                  <TitleBarControls>
                    <TitleBarControl action="minimize" />
                    <TitleBarControl action="restore" />
                    <TitleBarControl action="close" />
                  </TitleBarControls>
                )}
              </TitleBar>
            </div>
          ))}
        </div>
      </StressSection>

      <StressSection id="page-header" title={c.sections.pageHeader}>
        <div className="flex flex-col gap-8">
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{c.pageTitle}</PageHeaderTitle>
              <PageHeaderDescription>{c.pageDescription}</PageHeaderDescription>
            </PageHeaderContent>
            <PageHeaderActions>
              <Button>
                <PlusIcon />
                {c.newAgent}
              </Button>
            </PageHeaderActions>
          </PageHeader>
          <PageHeader>
            <PageHeaderMedia>
              <Avatar size="lg">
                <AvatarFallback>
                  <BotIcon />
                </AvatarFallback>
              </Avatar>
            </PageHeaderMedia>
            <PageHeaderContent>
              <PageHeaderTitle>
                {c.entity}
                <Badge variant="secondary">{c.version}</Badge>
              </PageHeaderTitle>
              {c.entityDescription && <PageHeaderDescription>{c.entityDescription}</PageHeaderDescription>}
            </PageHeaderContent>
            <PageHeaderActions>
              <Button variant="outline">{c.duplicate}</Button>
            </PageHeaderActions>
          </PageHeader>
        </div>
      </StressSection>

      <StressSection id="section" title={c.sections.section}>
        <Section>
          <SectionHeader>
            <SectionTitle>
              {c.sectionTitle}
              <span className="text-muted-foreground text-sm font-normal">{compact(c.sectionCount)}</span>
            </SectionTitle>
            <SectionDescription>{c.sectionDescription}</SectionDescription>
            <SectionAction>
              <Button variant="outline" size="sm">
                <PlusIcon />
                {c.add}
              </Button>
            </SectionAction>
          </SectionHeader>
          <SectionContent className="text-muted-foreground font-mono text-xs break-all">{c.sectionBody}</SectionContent>
        </Section>
      </StressSection>

      <StressSection id="dock" title={c.sections.dock} className="p-0 md:p-0">
        <div className="flex h-80 flex-col overflow-hidden rounded-xl">
          <div className="flex-1" />
          <Dock value={dockValue} onValueChange={setDockValue}>
            <DockResizeHandle />
            <DockHeader>
              <DockTabList>
                {c.tabs.map((tab) => (
                  <DockTab key={tab.value} value={tab.value} onClose={() => {}}>
                    <tab.icon />
                    {tab.label}
                  </DockTab>
                ))}
              </DockTabList>
              <DockActions>
                <DockClose />
              </DockActions>
            </DockHeader>
            {c.tabs.map((tab) => (
              <DockContent key={tab.value} value={tab.value} className="p-3 font-mono text-xs">
                <pre className="whitespace-pre-wrap break-all">{c.terminal}</pre>
              </DockContent>
            ))}
          </Dock>
        </div>
      </StressSection>

      <StressSection id="tab-bar" title={c.sections.tabBar}>
        <Row>
          <div className="w-full max-w-sm overflow-hidden rounded-xl border">
            <TabBar aria-label={c.sections.tabBar}>
              {c.tabBar.map((label, i) => {
                const Icon = navIcons[i]
                return (
                  <TabBarItem key={i} isActive={i === 0}>
                    <Icon />
                    <span>{label}</span>
                    {i === 0 && <Badge className="h-4 min-w-4 px-1 text-[10px]">{compact(c.tabBadge)}</Badge>}
                  </TabBarItem>
                )
              })}
            </TabBar>
          </div>
        </Row>
      </StressSection>

      <StressSection id="floating-panel" title={c.sections.floatingPanel} frame height={520}>
        <FloatingPanel defaultOpen>
          <FloatingPanelContent>
            <FloatingPanelHeader>
              <FloatingPanelTitle>{c.panelTitle}</FloatingPanelTitle>
              <FloatingPanelDescription className="break-all">{c.panelDescription}</FloatingPanelDescription>
            </FloatingPanelHeader>
            <FloatingPanelBody className="break-all">{c.panelBody}</FloatingPanelBody>
            <FloatingPanelFooter>
              <Button size="sm">{c.send}</Button>
            </FloatingPanelFooter>
          </FloatingPanelContent>
        </FloatingPanel>
      </StressSection>

      <StressSection id="floating-ball" title={c.sections.floatingBall} className="p-0 md:p-0">
        <div className="relative h-64 overflow-hidden rounded-xl">
          <FloatingBall>
            <FloatingBallTrigger aria-label={c.ball} title={c.ball}>
              <SparklesIcon />
            </FloatingBallTrigger>
          </FloatingBall>
          <FloatingBall defaultValue={{ side: "left", y: 0.2, tucked: true }}>
            <FloatingBallTrigger aria-label={c.ball}>
              <SparklesIcon />
            </FloatingBallTrigger>
          </FloatingBall>
        </div>
      </StressSection>
    </StressPage>
  )
}

/** A toggle-shaped button for title bars outside a SidebarProvider. */
function SidebarTriggerStandIn() {
  return (
    <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
      <PanelLeftIcon />
    </Button>
  )
}

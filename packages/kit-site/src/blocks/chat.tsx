import * as React from "react"
import {
  AlarmClockIcon,
  ArchiveIcon,
  BriefcaseIcon,
  ChevronsUpDownIcon,
  CircleHelpIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MessageSquareDotIcon,
  PanelRightIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  SquarePenIcon,
} from "kubai-icons-react/line"
import { CircleCheckIcon, CircleDollarSignIcon, ClockIcon, DatabaseIcon, FileIcon, FilesIcon, FolderIcon as WorkspaceIcon, MonitorIcon, ShieldAlertIcon, ShieldCheckIcon, ShieldHalfIcon } from "lucide-react"

import {
  AgentAvatar,
  AppIcon,
  AppShell,
  AppShellBody,
  AppShellSurface,
  Avatar,
  AvatarFallback,
  Bubble,
  BubbleContent,
  Button,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesTitle,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderStats,
  ChatHeaderTitle,
  cn,
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextTrigger,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Diff,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconText,
  Markdown,
  Message,
  MessageContent,
  MessageFooter,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  ModelSelectorLogo,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputDetails,
  PromptInputDetailsHint,
  PromptInputDock,
  PromptInputExpand,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Sidebar,
  SidebarColumn,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarOpenOnly,
  SidebarProvider,
  SidebarRailOnly,
  SidebarSplitRow,
  SidebarTrigger,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
  useKitLocale,
  formatTokenCount,
  useSidebar,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import { brandMark } from "../site/brand-mark"
import { NavIcon } from "../site/nav-icon"

import {
  agents,
  composerContext,
  machineName,
  machines,
  models,
  person,
  projectPath,
  projects,
  sessionList,
  sessionModels,
  sessions,
  uploadCost,
  uploadRun,
  usd,
  type Session,
} from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "The app’s chat: sidebar, conversation, message box",
    zh: "应用的对话界面：侧栏、对话和输入框",
  },
  category: "chat",
  featured: true,
  height: 800,
  replaces: "The Web App's shell and chat page (packages/web/src/web-app, library/session/src/web)",
}

const chat = sessions.uploadTest

const copy = {
  en: {
    fold: ["Collapse sidebar", "Expand sidebar"],
    search: "Search",
    find: "Search chats",
    nothing: "No chats found",
    project: "Project",
    projects: ["Mia’s project", "Support"],
    newChat: "New chat",
    agents: "Agents",
    updates: "1 update",
    apps: "App Center",
    chats: "Workspaces",
    newFolder: "New workspace",
    role: "Admin",
    account: "Account settings",
    help: "Help",
    archived: "Archived chats",
    settings: "Settings",
    marks: { waiting: "Waiting for your approval", running: "Running", unread: "New reply", scheduled: "Runs on a schedule", channel: "Relayed to a messaging channel" },
    details: "Chat details",
    cost: "Cost",
    tokens: "Tokens",
    time: "Time taken",
    ask: "The upload e2e test fails about one run in five. Find out why and fix it.",
    copyMessage: "Copy message",
    copyReply: "Copy reply",
    done: "Done",
    running: "Running",
    stopped: "Stopped",
    steps: (n: number) => (n === 1 ? "1 step" : `${n} steps`),
    read: "Read",
    ran: "Ran",
    edited: "Edited",
    searched: "Searched",
    editing: "Editing",
    answer:
      "The test waits a fixed 500 ms for the upload to finish, and on a slow run the upload takes longer. I replaced the `waitForTimeout` with an assertion on the status message, which retries until it appears.\n\nTen runs in a row now pass. Want me to look for other fixed waits in the suite?",
    files: (n: number) => `${n} files`,
    reply: "Yes, fix any you find.",
    streamed:
      "I searched e2e/ and found two more fixed waits, in login.spec.ts and settings.spec.ts. Both now wait for the element they need instead of a set time, and the suite passes ten runs in a row.",
    message: ["Type a message, / for commands", "Type a message"],
    steer: ["Message the running agent", "Message"],
    folder: "Folder",
    machine: "Machine",
    permission: "Permission",
    levels: { read: "Read only", workspace: "Write in workspace", all: "Full access" },
    model: "Model",
    thinking: "High",
  },
  zh: {
    fold: ["收起侧栏", "展开侧栏"],
    search: "搜索",
    find: "搜索对话",
    nothing: "没有匹配的对话",
    project: "Project",
    projects: ["Mia 的 Project", "客服团队"],
    newChat: "新建对话",
    agents: "Agent",
    updates: "1 个更新",
    apps: "应用中心",
    chats: "工作区",
    newFolder: "新建工作区",
    role: "管理员",
    account: "账户设置",
    help: "帮助",
    archived: "已归档对话",
    settings: "设置",
    marks: { waiting: "等你审批", running: "运行中", unread: "运行结束，未读", scheduled: "有待触发的定时任务", channel: "已转发到消息频道" },
    details: "对话信息",
    cost: "费用",
    tokens: "Token",
    time: "用时",
    ask: "上传的 e2e 测试大约 5 次失败 1 次。找出原因并修好它。",
    copyMessage: "复制消息",
    copyReply: "复制回复",
    done: "运行完毕",
    running: "运行中",
    stopped: "已停止",
    steps: (n: number) => `${n} 步`,
    read: "读取",
    ran: "运行",
    edited: "编辑",
    searched: "搜索",
    editing: "正在编辑",
    answer:
      "测试固定等 500 毫秒让上传完成，运行慢的时候上传会更久。我把 `waitForTimeout` 换成了对状态消息的断言，它会一直重试直到消息出现。\n\n现在连续跑 10 次都通过了。要我再找找测试里其他固定等待吗？",
    files: (n: number) => `${n} 个文件`,
    reply: "好，找到的都修掉。",
    streamed:
      "我在 e2e/ 里又找到两处固定等待，分别在 login.spec.ts 和 settings.spec.ts。现在它们都改为等待所需的元素出现，而不是等一段固定时间，整套测试连续十次都通过了。",
    message: ["输入消息，/ 使用命令", "输入消息"],
    steer: ["给运行中的 Agent 留言", "留言"],
    folder: "文件夹",
    machine: "机器",
    permission: "权限",
    levels: { read: "只读", workspace: "仅工作区可写", all: "完全访问" },
    model: "模型",
    thinking: "高",
  },
}

function useCopy() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  return { lang, t: copy[lang] } as const
}

/** The controls on the window's thin top row are lower than elsewhere. A finger keeps the full size. */
const TOP_ROW = "md:pointer-fine:[--bar-control:--spacing(5.75)] md:pointer-fine:[--bar-field:--spacing(5.375)] md:pointer-fine:[--bar-inset:0px]"

export default function ChatBlock() {
  const [searching, setSearching] = React.useState(false)
  const search = () => setSearching(true)
  return (
    <SidebarProvider style={{ "--sidebar-width": "20rem", "--sidebar-width-icon": "calc(var(--spacing) * 10.5)" } as React.CSSProperties}>
      {/* The sidebar and the page are two surfaces side by side, under one row across the window's top. */}
      <AppShell variant="panes" className="[--shell-row:--spacing(12)] md:pointer-fine:[--shell-row:--spacing(7)]">
        <AppShellBody>
          <AppShellSurface />
          <Sidebar collapsible="icon" layout="expanded">
            <SidebarColumn>
              <AppSidebar onSearch={search} />
            </SidebarColumn>
          </Sidebar>
          <AppShellSurface whole />
          <WindowButtons onSearch={search} />
          <SidebarInset data-prompt-input-room="">
            <Conversation />
          </SidebarInset>
        </AppShellBody>
      </AppShell>
      <SearchDialog open={searching} onOpenChange={setSearching} />
    </SidebarProvider>
  )
}

/** The row's own buttons stay in place while the sidebar folds. A phone has them in the page's bar and in the sidebar. */
function WindowButtons({ onSearch }: { onSearch: () => void }) {
  const { t } = useCopy()
  const label = t.fold[useSidebar().state === "expanded" ? 0 : 1]
  return (
    <div className={cn("absolute start-0 top-0 z-raised hidden h-(--shell-row) items-center gap-0.75 ps-2.5 md:flex", TOP_ROW)}>
      <Tooltip>
        <TooltipTrigger render={<SidebarTrigger aria-label={label} className="not-hover:aria-expanded:bg-transparent" />}>
          <NavIcon icon={PanelRightIcon} style={{ scale: "-1 1" }} />
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <IconButton icon={SearchIcon} label={t.search} side="bottom" onClick={onSearch} />
    </div>
  )
}

function IconButton({ icon, label, side, ...props }: { icon: typeof SearchIcon; label: string; side?: "top" | "bottom" } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} {...props} />}>
        <NavIcon icon={icon} />
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Folded, every row with an icon keeps it in its place, and only the list of chats goes. */
function AppSidebar({ onSearch }: { onSearch: () => void }) {
  const { t } = useCopy()
  const { isMobile } = useSidebar()
  const [chosen, setChosen] = React.useState(0)
  const project = t.projects[chosen]
  const foot = [
    { icon: CircleHelpIcon, label: t.help },
    { icon: ArchiveIcon, label: t.archived },
    { icon: SettingsIcon, label: t.settings },
  ]
  return (
    <>
      <SidebarHeader className="pb-0 md:pt-0">
        <SidebarMenu compact>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="compact" icon={<NavIcon icon={BriefcaseIcon} />} tooltip={project} />}>
                <span className="min-w-0 flex-1 truncate font-medium">{project}</span>
                <NavIcon icon={ChevronsUpDownIcon} box={14} className="text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-(--anchor-width) min-w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t.project}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={chosen} onValueChange={setChosen}>
                    {t.projects.map((name, i) => (
                      <DropdownMenuRadioItem key={name} value={i} closeOnClick>
                        {name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton size="compact" icon={<NavIcon icon={SquarePenIcon} />} tooltip={t.newChat}>
              <span>{t.newChat}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton size="compact" icon={<AppIcon app="agents" size={16} />} tooltip={t.agents}>
              <span className="min-w-0 flex-1 truncate">{t.agents}</span>
              <span className="text-xs font-medium">{t.updates}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton size="compact" icon={<AppIcon app="app-center" size={16} />} tooltip={t.apps}>
              <span>{t.apps}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {isMobile ? (
            <SidebarMenuItem>
              <SidebarMenuButton size="compact" icon={<NavIcon icon={SearchIcon} />} onClick={onSearch}>
                <span>{t.search}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ) : null}
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        <SidebarOpenOnly list>
          <SidebarGroup className="py-0">
            <div className="flex items-center gap-1 pt-1.5 text-muted-foreground">
              <SidebarGroupLabel render={<h2 />} className="flex-1">
                {t.chats}
              </SidebarGroupLabel>
              <IconButton icon={FolderPlusIcon} label={t.newFolder} size="icon-xs" />
            </div>
            {projects.map((folder) => (
              <Folder key={folder} name={folder} chats={sessionList.filter((s) => s.project === folder)} />
            ))}
          </SidebarGroup>
        </SidebarOpenOnly>
      </SidebarContent>
      <SidebarFooter className="relative">
        <SidebarRailOnly className="absolute start-2 bottom-full w-[calc(var(--sidebar-width-icon)-(--spacing(4)))]">
          <SidebarMenu compact>
            {foot.map(({ icon, label }) => (
              <SidebarMenuItem key={label}>
                <SidebarMenuButton size="compact" icon={<NavIcon icon={icon} />} tooltip={label} aria-label={label} />
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarRailOnly>
        <SidebarSplitRow
          className="text-muted-foreground [--sidebar-row-actions:--spacing(24)]"
          actions={foot.map(({ icon, label }) => (
            <IconButton key={label} icon={icon} label={label} />
          ))}
        >
          <SidebarMenuButton
            size="compact"
            className="text-sidebar-foreground"
            icon={
              <Avatar size="sm">
                <AvatarFallback />
              </Avatar>
            }
            tooltip={t.account}
          >
            <span className="truncate font-medium">{person.name}</span>
            <span className="ms-1.5 text-xs text-muted-foreground">{t.role}</span>
          </SidebarMenuButton>
        </SidebarSplitRow>
      </SidebarFooter>
    </>
  )
}

/** A workspace folder and its chats, one line each. The titles start under the folder's name. */
function Folder({ name, chats }: { name: string; chats: Session[] }) {
  const { lang } = useCopy()
  const [open, setOpen] = React.useState(true)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pb-0.5">
      <SidebarMenu>
        <SidebarMenuItem>
          <CollapsibleTrigger render={<SidebarMenuButton size="compact" icon={<NavIcon icon={open ? FolderOpenIcon : FolderIcon} />} />}>
            <span className="truncate">{name}</span>
          </CollapsibleTrigger>
        </SidebarMenuItem>
      </SidebarMenu>
      <CollapsibleContent>
        <SidebarGroupContent className="pt-0.5">
          <SidebarMenu compact indicator>
            {chats.map((s) => (
              <SidebarMenuItem key={s.id}>
                <SidebarMenuButton size="compact" isActive={s === chat} aria-current={s === chat ? "page" : undefined} icon={null}>
                  <span className={cn("min-w-0 flex-1 truncate", s.unread ? "font-semibold" : s !== chat && "text-sidebar-foreground/80")}>
                    {s.title[lang]}
                  </span>
                  <ChatMark chat={s} />
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One mark at the row's end: the most urgent thing there is to say. */
function ChatMark({ chat }: { chat: Session }) {
  const { t } = useCopy()
  const state =
    chat.status === "waiting" || chat.status === "running" ? chat.status : chat.unread ? "unread" : chat.scheduled ? "scheduled" : chat.channel ? "channel" : null
  if (!state) return null
  const icon = {
    waiting: <StatusIcon status="pending" />,
    running: <StatusIcon status="running" />,
    unread: <NavIcon icon={MessageSquareDotIcon} box={14} className="text-info" />,
    scheduled: <NavIcon icon={AlarmClockIcon} box={14} className="text-muted-foreground" />,
    channel: <NavIcon icon={SendIcon} box={14} className="text-muted-foreground" />,
  }[state]
  return (
    <span role="img" aria-label={t.marks[state]} className="ms-2 -me-1 flex w-5 shrink-0 justify-center">
      {icon}
    </span>
  )
}

function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { lang, t } = useCopy()
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={t.search} description={t.find}>
      <CommandInput placeholder={t.find} />
      <CommandList>
        <CommandEmpty>{t.nothing}</CommandEmpty>
        <CommandGroup>
          {sessionList.map((s) => (
            <CommandItem key={s.id} value={s.title[lang]} onSelect={() => onOpenChange(false)}>
              <span className="truncate">{s.title[lang]}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}

type Turn = { id: number; role: "user" | "assistant"; text: string }

/** What the person sends is added at the end, and a scripted reply streams in under it. */
function useScriptedTurns(reply: string) {
  const [turns, setTurns] = React.useState<Turn[]>([])
  const [running, setRunning] = React.useState(true)
  const next = React.useRef(0)
  const timer = React.useRef(0)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])
  const stop = () => {
    window.clearTimeout(timer.current)
    setRunning(false)
  }
  const send = (text: string) => {
    window.clearTimeout(timer.current)
    const id = (next.current += 2)
    setTurns((t) => [...t, { id, role: "user", text }])
    setRunning(true)
    const stream = (shown: number) => {
      setTurns((t) => [...t.filter((x) => x.id !== id + 1), { id: id + 1, role: "assistant", text: reply.slice(0, shown) }])
      if (shown < reply.length) timer.current = window.setTimeout(() => stream(shown + 4), 30)
      else setRunning(false)
    }
    timer.current = window.setTimeout(() => stream(4), 600)
  }
  return { turns, running, send, stop }
}

function Conversation() {
  const { lang, t } = useCopy()
  const { state } = useSidebar()
  const { turns, running, send, stop } = useScriptedTurns(t.streamed)
  return (
    <>
      <ChatHeader
        className={cn(
          TOP_ROW,
          "md:[--pane-header-height:var(--shell-row)] md:border-transparent md:bg-transparent",
          // Folded, the title starts after the window's buttons, which reach past the column of icons.
          state === "collapsed" && "md:ps-7"
        )}
      >
        <SidebarTrigger aria-label={t.fold[1]} className="-ms-2 md:hidden">
          <NavIcon icon={PanelRightIcon} style={{ scale: "-1 1" }} />
        </SidebarTrigger>
        <ChatHeaderContent>
          <ChatHeaderTitle>{chat.title[lang]}</ChatHeaderTitle>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <ChatFacts />
        </ChatHeaderActions>
      </ChatHeader>
      <MessageScrollerProvider>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport className="px-4 md:px-6">
            <MessageScrollerContent className="mx-auto max-w-3xl gap-6 pt-4 pb-7">
              <MessageScrollerItem>
                <Asked text={t.ask} at={uploadRun.askedAt} />
              </MessageScrollerItem>
              <MessageScrollerItem>
                <FirstReply />
              </MessageScrollerItem>
              <MessageScrollerItem>
                <Asked text={t.reply} at={uploadRun.answeredAt} />
              </MessageScrollerItem>
              <MessageScrollerItem>
                <SearchRun running={running && turns.length === 0} />
              </MessageScrollerItem>
              {turns.map((turn) => (
                <MessageScrollerItem key={turn.id} scrollAnchor={turn.role === "user"}>
                  {turn.role === "user" ? <Asked text={turn.text} /> : <Markdown>{turn.text}</Markdown>}
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <PromptInputDock className="px-4 md:px-6">
        <div className="mx-auto max-w-3xl">
          <Composer running={running} onSend={send} onStop={stop} />
        </div>
      </PromptInputDock>
    </>
  )
}

/** What the chat has taken so far. The figures open the same facts in words. */
function ChatFacts() {
  const { t } = useCopy()
  const facts = [
    { icon: <CircleDollarSignIcon />, term: t.cost, value: usd(uploadCost) },
    { icon: <DatabaseIcon />, term: t.tokens, value: formatTokenCount(uploadRun.tokens) },
    { icon: <ClockIcon />, term: t.time, value: uploadRun.worked },
  ]
  return (
    <Popover>
      <PopoverTrigger render={<ChatHeaderStats label={t.details} />}>
        {facts.map(({ icon, term, value }) => (
          <IconText key={term} icon={icon} label={term}>
            {value}
          </IconText>
        ))}
      </PopoverTrigger>
      <PopoverContent align="end">
        <DescriptionList size="sm">
          {facts.map(({ term, value }) => (
            <DescriptionListItem key={term}>
              <DescriptionListTerm>{term}</DescriptionListTerm>
              <DescriptionListDetails>{value}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
      </PopoverContent>
    </Popover>
  )
}

function Asked({ text, at }: { text: string; at?: string }) {
  const { t } = useCopy()
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent>{text}</BubbleContent>
        </Bubble>
        <MessageFooter>
          {at ? <span className="text-muted-foreground">{at}</span> : null}
          <CopyButton value={text} size="icon-xs" aria-label={t.copyMessage} />
        </MessageFooter>
      </MessageContent>
    </Message>
  )
}

const before = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await page.waitForTimeout(500)
  await expect(page.getByText("report.pdf")).toBeVisible()
})`

const after = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await expect(page.getByRole("status")).toHaveText("Uploaded")
  await expect(page.getByText("report.pdf")).toBeVisible()
})`

/** One step of the work: what was done to what, and its result folded under it. */
function Step({ title, target, open, children }: { title: string; target: string; open?: boolean; children?: React.ReactNode }) {
  const line = (
    <TraceLine>
      <TraceTitle>{title}</TraceTitle>
      <TraceTarget code>{target}</TraceTarget>
    </TraceLine>
  )
  if (!children) return line
  return (
    <TraceCollapsible defaultOpen={open}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function Output({ children }: { children: string }) {
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap>{children}</CodeBlockContent>
    </CodeBlock>
  )
}

function FirstReply() {
  const { t } = useCopy()
  const spec = chat.files![0].path
  return (
    <div className="flex flex-col gap-3">
      {/* The steps fold under one line once the work is done. */}
      <TraceCollapsible variant="group">
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CircleCheckIcon />
            </TraceIcon>
            <TraceTitle>{t.done}</TraceTitle>
            <TraceMeta>
              {t.steps(4)} {uploadRun.worked}
            </TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <Step title={t.read} target={spec} />
            <Step title={t.ran} target="pnpm test:e2e upload --repeat-each 10">
              <Output>{'8 passed, 2 failed\nTimed out waiting for getByText("report.pdf")'}</Output>
            </Step>
            <Step title={t.edited} target={spec} open>
              <Diff before={before} after={after} language="ts">
                <DiffHeader>
                  <DiffTitle>{spec}</DiffTitle>
                  <DiffStat />
                </DiffHeader>
                <DiffContent />
              </Diff>
            </Step>
            <Step title={t.ran} target="pnpm test:e2e upload --repeat-each 10">
              <Output>10 passed</Output>
            </Step>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <Markdown>{t.answer}</Markdown>
      <Changes>
        <ChangesHeader>
          <FilesIcon />
          <ChangesTitle>{t.files(chat.files!.length)}</ChangesTitle>
        </ChangesHeader>
        <ChangesList>
          {chat.files!.map(({ path }) => (
            <ChangesItem key={path} render={<button type="button" />}>
              <ChangesItemIcon>
                <FileIcon />
              </ChangesItemIcon>
              <ChangesPath path={path} />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
      <MessageFooter className="px-0">
        <CopyButton value={t.answer} size="icon-xs" aria-label={t.copyReply} className="-ms-1.5" />
        <span className="flex gap-3">
          <span>{uploadRun.answeredAt}</span>
          <IconText icon={<CircleDollarSignIcon />} label={t.cost}>
            {usd(uploadCost)}
          </IconText>
          <IconText icon={<ClockIcon />} label={t.time}>
            {uploadRun.worked}
          </IconText>
        </span>
      </MessageFooter>
    </div>
  )
}

/** The run going on now: its line names the state, and the steps so far stand under it. */
function SearchRun({ running }: { running: boolean }) {
  const { t } = useCopy()
  return (
    <TraceCollapsible variant="group" defaultOpen>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? "running" : undefined}>
          <TraceIcon>
            <StatusIcon status={running ? "running" : "stopped"} />
          </TraceIcon>
          <TraceTitle>{running ? t.running : t.stopped}</TraceTitle>
          <TraceMeta>{t.steps(3)}</TraceMeta>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          <Step title={t.searched} target="waitForTimeout">
            <Output>{"e2e/login.spec.ts:18\ne2e/settings.spec.ts:42"}</Output>
          </Step>
          <Step title={t.read} target="e2e/login.spec.ts" />
          <Step title={running ? t.editing : t.edited} target="e2e/login.spec.ts" />
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

type Level = "read" | "workspace" | "all"

const levelIcons = {
  read: <ShieldCheckIcon className="text-success" />,
  workspace: <ShieldHalfIcon className="text-warning-mark" />,
  all: <ShieldAlertIcon className="text-warning-mark" />,
}

/** The message box, and under it what the next message goes to: who, where, with what rights, on which model. */
function Composer({ running, onSend, onStop }: { running: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const { lang, t } = useCopy()
  const [level, setLevel] = React.useState<Level>("workspace")
  const [model, setModel] = React.useState<(typeof sessionModels)[number]>(models.opus)
  const agent = agents.coder.name
  const folder = projectPath(chat.project)
  const machine = machineName(machines[chat.machine], lang)
  return (
    <>
      <PromptInput
        variant="raised"
        inline
        onSubmit={({ text }) => {
          if (text.trim()) onSend(text.trim())
        }}
      >
        <PromptInputBody>
          <PromptInputTextarea hints={running ? t.steer : t.message} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
          </PromptInputTools>
          <PromptInputSubmit status={running ? "streaming" : "ready"} onStop={onStop} />
        </PromptInputFooter>
        <PromptInputExpand />
      </PromptInput>
      {/* As the row narrows, words leave one after another (`data-leave`) and the marks stay. */}
      <PromptInputDetails>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" />}>
            <AgentAvatar id="agent_coder" size="xs" />
            <span data-leave="2">{agent}</span>
          </TooltipTrigger>
          <PromptInputDetailsHint>{agent}</PromptInputDetailsHint>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" data-shorten="5" aria-label={`${t.folder}: ${chat.project}`} />}>
            <WorkspaceIcon aria-hidden />
            <span data-leave="6" className="min-w-0 truncate">
              {chat.project}
            </span>
          </TooltipTrigger>
          <PromptInputDetailsHint>{folder}</PromptInputDetailsHint>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<span />}>
            <MonitorIcon aria-hidden />
            <span data-leave="1">{machine}</span>
          </TooltipTrigger>
          <PromptInputDetailsHint>
            {t.machine}: {machine}
          </PromptInputDetailsHint>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" aria-label={`${t.permission}: ${t.levels[level]}`} />}>
            {levelIcons[level]}
            <span data-leave="3">{t.levels[level]}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start">
            <DropdownMenuRadioGroup value={level} onValueChange={setLevel}>
              {(Object.keys(t.levels) as Level[]).map((id) => (
                <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                  {levelIcons[id]}
                  {t.levels[id]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {/* `ms-auto` starts the row's far end: what answers, and how full its context is. */}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" className="ms-auto" aria-label={`${t.model}: ${model.name}`} />}>
            <ModelSelectorLogo provider={model.provider}>{brandMark(model.provider)}</ModelSelectorLogo>
            <span>{model.name}</span>
            <span data-leave="4" className="text-muted-foreground">
              {t.thinking}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end">
            <DropdownMenuRadioGroup value={model.id} onValueChange={(id) => setModel(sessionModels.find((m) => m.id === id) ?? model)}>
              {sessionModels.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id} closeOnClick>
                  {m.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Context usedTokens={composerContext.messages + composerContext.tools + composerContext.system} maxTokens={composerContext.max}>
          <ContextTrigger />
          <ContextContent>
            <ContextContentHeader />
            <ContextContentBody />
          </ContextContent>
        </Context>
      </PromptInputDetails>
    </>
  )
}

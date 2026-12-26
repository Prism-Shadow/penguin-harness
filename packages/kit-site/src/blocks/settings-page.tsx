import * as React from "react"
import { GlobeIcon, MessageCircleIcon, SettingsIcon, ShieldIcon, UserIcon } from "kubai-icons-react"
import * as Line from "kubai-icons-react/line"
import { ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, ListIcon, ListTreeIcon, MinusIcon, PlusIcon } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  AppShell,
  AppShellBody,
  AppShellSurface,
  Bubble,
  BubbleContent,
  Button,
  ButtonGroup,
  cn,
  Input,
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupFooter,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Kbd,
  Markdown,
  Message,
  MessageContent,
  PageFrame,
  PictureChoice,
  PictureChoiceLabel,
  PictureChoiceMedia,
  PictureChoiceNote,
  PictureChoices,
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  RadioGroup,
  RadioGroupItem,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsHero,
  SettingsHeroMedia,
  SettingsHeroTitle,
  Sidebar,
  SidebarColumn,
  SidebarContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarOpenOnly,
  SidebarProvider,
  SidebarSearch,
  SidebarTrigger,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
  useKitLocale,
  useSidebar,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import { NavIcon } from "../site/nav-icon"

import { machineName, machines, person, versions } from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "The app’s settings: pages in the sidebar, rows on the right",
    zh: "应用的设置：侧栏列出页面，右边是一行行设置",
  },
  category: "settings",
  featured: true,
  height: 800,
  replaces: "The Web App's settings (library/setting/src/web/settings-route.tsx, settings-sidebar.tsx, settings-kit.tsx)",
}

type PageId = "chat" | "account" | "access" | "server" | "general"

/** A page's icon twice: in colour over the page, and as a line in the sidebar. */
const pages: Record<PageId, { icon: typeof UserIcon; line: typeof UserIcon }> = {
  chat: { icon: MessageCircleIcon, line: Line.MessageCircleIcon },
  account: { icon: UserIcon, line: Line.UserIcon },
  access: { icon: ShieldIcon, line: Line.ShieldIcon },
  server: { icon: GlobeIcon, line: Line.GlobeIcon },
  general: { icon: SettingsIcon, line: Line.SettingsIcon },
}

/** The pages grouped by whom they are for. The last one stands alone, without a heading. */
const groups: { id: "personal" | "agents" | "admin" | null; pages: PageId[] }[] = [
  { id: "personal", pages: ["chat", "account"] },
  { id: "agents", pages: ["access"] },
  { id: "admin", pages: ["server"] },
  { id: null, pages: ["general"] },
]

const copy = {
  en: {
    title: "Settings",
    fold: ["Collapse sidebar", "Expand sidebar"],
    exit: "Back to app",
    back: "Back",
    forward: "Forward",
    search: "Search",
    nothing: (q: string) => `No results for “${q}”`,
    nav: "Settings pages",
    groups: { personal: "Personal", agents: "Agents & data", admin: "Administration" },
    pages: {
      chat: "Chat & notifications",
      account: "Account",
      access: "Agent access",
      server: "Server",
      general: "General & updates",
    } as Record<PageId, string>,
    undo: "Undo changes",
    save: "Save",
    everyone: "Everyone on this server",
    chat: {
      preview: "Preview",
      ask: "Use Homebrew in the install steps",
      reply: "I’ll check the Homebrew docs first, then change `README.md`.",
      draft: "Add how to uninstall it, too",
      add: "Add",
      steps: ["Searched", "Read", "Edited"],
      process: "How much of the work shows",
      looks: {
        compact: ["Compact", "Only the current step"],
        standard: ["Standard", "Every step in a list"],
        expanded: ["Expanded", "Thinking and results open"],
      },
      send: ["Send with", "With ⌘Enter selected, Enter starts a new line. Shift+Enter always does."],
      steer: "Mid-run send mode",
      ways: {
        steer: ["Steer", "Goes into the run with the agent’s next turn."],
        queue: ["Queue", "Waits until the run has finished."],
        interrupt: ["Interrupt", "Stops the run and starts with your message."],
      },
      original: ["Upload original images", "Photos keep full size and quality, using more data."],
      notice: ["Task completion notifications", "Shows while the window is in the background."],
    },
    account: {
      profile: "Profile",
      nickname: ["Nickname", "Shown in the sidebar and chats; blank shows your username."],
      signIn: "Sign-in",
      two: ["Two-step sign-in", "Asks for a code from your phone on a new device."],
      out: [`Signed in as ${person.name}`, "To come back, you sign in again with your username and password."],
      signOut: "Sign out",
    },
    access: {
      machine: "Machine",
      mode: "What Agents can do in a new conversation",
      modes: {
        ask: ["Always ask", "Every command and every change waits for you."],
        workspace: ["Workspace write", "Changes files in the workspace. Asks for anything outside it."],
        read: ["Read only", "Reads files and changes none."],
      },
      note: "Only new conversations change. A single one has its own permission button under the message box.",
    },
    server: {
      proxy: "Proxy",
      address: ["Proxy address", "Like http://127.0.0.1:7890. Blank follows the system proxy."],
      system: "System proxy",
      app: ["The app itself uses the proxy", "Such as for model calls and plugin downloads."],
      agents: ["Commands use the proxy", "Commands the Agents run get HTTP(S)_PROXY in their environment."],
      note: "The app itself always reaches this computer and the local network directly.",
      api: "Agent API",
      allow: ["Allow the Agent API", "Off refuses every agent’s API requests; per-agent switches and keys are kept."],
    },
    general: {
      app: "App",
      language: ["Language", "Follow system uses your browser’s or system’s."],
      system: "Follow system",
      update: "Software update",
      version: [`PenguinHarness ${versions.app}`, `Downloading ${versions.update}`],
      reset: ["Reset all settings", "Chats and files are kept."],
      resetAction: "Reset",
      resetAsk: "Reset all settings?",
      resetWhat: "Every setting goes back to its default. Chats and files are kept.",
      cancel: "Cancel",
    },
  },
  zh: {
    title: "设置",
    fold: ["收起侧栏", "展开侧栏"],
    exit: "返回应用",
    back: "后退",
    forward: "前进",
    search: "搜索",
    nothing: (q: string) => `没有找到“${q}”`,
    nav: "设置页面",
    groups: { personal: "个人", agents: "Agent 与数据", admin: "管理" },
    pages: {
      chat: "对话与通知",
      account: "账户",
      access: "Agent 权限",
      server: "服务端",
      general: "通用与更新",
    } as Record<PageId, string>,
    undo: "撤销改动",
    save: "保存",
    everyone: "对本服务端的所有用户",
    chat: {
      preview: "预览",
      ask: "安装步骤改用 Homebrew",
      reply: "先对照 Homebrew 的说明，再改 `README.md`。",
      draft: "卸载的办法也写上",
      add: "添加",
      steps: ["搜索", "读取", "编辑"],
      process: "过程显示多少",
      looks: {
        compact: ["紧凑", "只有当前这一步"],
        standard: ["标准", "列出每一步"],
        expanded: ["展开", "思考和结果都打开"],
      },
      send: ["发送消息", "选用 ⌘Enter 后，单按 Enter 即可换行。Shift+Enter 始终换行。"],
      steer: "运行中发送方式",
      ways: {
        steer: ["引导", "随下一轮对话送达运行中的 Agent。"],
        queue: ["排队", "等这次运行结束后再发送。"],
        interrupt: ["打断", "停止运行，从你的消息重新开始。"],
      },
      original: ["上传原图", "照片保持原尺寸和画质，更耗流量。"],
      notice: ["任务完成通知", "窗口在后台时弹出。"],
    },
    account: {
      profile: "个人资料",
      nickname: ["昵称", "侧栏和对话里显示的名字；留空时显示用户名。"],
      signIn: "登录",
      two: ["两步登录", "在新设备上登录时，还要输入手机上的验证码。"],
      out: [`已登录：${person.name}`, "退出后，要用用户名和密码重新登录。"],
      signOut: "登出",
    },
    access: {
      machine: "机器",
      mode: "新对话里，Agent 可以做什么",
      modes: {
        ask: ["总是询问", "每条命令和每次改动都等你同意。"],
        workspace: ["仅工作区可写", "可以修改工作区的文件，工作区以外的操作先问你。"],
        read: ["只读", "只读取文件，不做修改。"],
      },
      note: "只影响之后的新对话。单个对话在输入框下的权限按钮里改。",
    },
    server: {
      proxy: "代理",
      address: ["代理地址", "形如 http://127.0.0.1:7890；留空则跟随系统代理。"],
      system: "系统代理",
      app: ["应用自己走代理", "例如调用模型和下载插件。"],
      agents: ["命令走代理", "Agent 运行的命令会带上 HTTP(S)_PROXY 环境变量。"],
      note: "应用自己访问本机和内网的地址时，总是直接连接。",
      api: "Agent API",
      allow: ["允许 Agent API", "关闭后所有 Agent 的 API 请求均被拒绝；各 Agent 的开关、审批模式与密钥保留。"],
    },
    general: {
      app: "应用",
      language: ["语言", "跟随系统时用浏览器或系统的语言。"],
      system: "跟随系统",
      update: "软件更新",
      version: [`PenguinHarness ${versions.app}`, `正在下载 ${versions.update}`],
      reset: ["重置所有设置", "对话和文件都会保留。"],
      resetAction: "重置",
      resetAsk: "重置所有设置？",
      resetWhat: "每项设置都恢复为默认值。对话和文件都会保留。",
      cancel: "取消",
    },
  },
}

function useCopy() {
  return copy[useKitLocale() === "zh" ? "zh" : "en"]
}

/** The pages looked at so far, for the two arrows over the page. */
function useVisits(first: PageId) {
  const [visits, setVisits] = React.useState({ list: [first], at: 0 })
  const go = (page: PageId) =>
    setVisits(({ list, at }) => (list[at] === page ? { list, at } : { list: [...list.slice(0, at + 1), page], at: at + 1 }))
  const step = (by: number) => setVisits(({ list, at }) => ({ list, at: at + by }))
  return {
    page: visits.list[visits.at],
    go,
    back: visits.at > 0 ? () => step(-1) : undefined,
    forward: visits.at < visits.list.length - 1 ? () => step(1) : undefined,
  }
}

/** The controls on the window's thin top row are lower than elsewhere. A finger keeps the full size. */
const TOP_ROW = "md:pointer-fine:[--bar-control:--spacing(5.75)] md:pointer-fine:[--bar-inset:0px]"

export default function SettingsPage() {
  const t = useCopy()
  const { page, go, back, forward } = useVisits("chat")
  // What is typed is kept here, so it is still there after a look at another page.
  const nickname = useDraft(person.name as string)
  const proxy = useDraft("")
  return (
    <SidebarProvider style={{ "--sidebar-width": "20rem", "--sidebar-width-icon": "calc(var(--spacing) * 10.5)" } as React.CSSProperties}>
      <AppShell variant="panes" className="[--shell-row:--spacing(12)] md:pointer-fine:[--shell-row:--spacing(7)]">
        <AppShellBody>
          <AppShellSurface />
          <Sidebar collapsible="icon" layout="expanded">
            <SidebarColumn>
              <SettingsSidebar page={page} onOpen={go} />
            </SidebarColumn>
          </Sidebar>
          <AppShellSurface whole />
          <div className={cn("absolute start-0 top-0 z-raised hidden h-(--shell-row) items-center ps-2.5 md:flex", TOP_ROW)}>
            <FoldButton />
          </div>
          <SidebarInset>
            <PageArrows back={back} forward={forward} />
            <PageFrame key={page} contentClassName="max-w-3xl gap-6 pt-2 pb-10 md:pt-6">
              <SettingsHero className="pb-1">
                <SettingsHeroMedia>
                  <NavIcon icon={pages[page].icon} box={40} />
                </SettingsHeroMedia>
                <SettingsHeroTitle>{t.pages[page]}</SettingsHeroTitle>
              </SettingsHero>
              {page === "chat" ? <ChatPage /> : null}
              {page === "account" ? <AccountPage nickname={nickname} /> : null}
              {page === "access" ? <AccessPage /> : null}
              {page === "server" ? <ServerPage proxy={proxy} /> : null}
              {page === "general" ? <GeneralPage /> : null}
            </PageFrame>
          </SidebarInset>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}

function FoldButton() {
  const t = useCopy()
  const { isMobile, state } = useSidebar()
  const label = t.fold[!isMobile && state === "expanded" ? 0 : 1]
  return (
    <Tooltip>
      <TooltipTrigger render={<SidebarTrigger aria-label={label} className="not-hover:aria-expanded:bg-transparent" />}>
        <NavIcon icon={Line.PanelRightIcon} style={{ scale: "-1 1" }} />
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/** The window's top row over the page. On a phone it also holds the button that opens the sidebar. */
function PageArrows({ back, forward }: { back?: () => void; forward?: () => void }) {
  const t = useCopy()
  return (
    <div className={cn("flex h-(--shell-row) shrink-0 items-center gap-2 px-3 md:px-4", TOP_ROW)}>
      <span className="contents md:hidden">
        <FoldButton />
      </span>
      <ButtonGroup aria-label={t.title}>
        <Button variant="ghost" size="icon-sm" aria-label={t.back} disabled={!back} onClick={back}>
          <ChevronLeftIcon className="rtl:-scale-x-100" />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={t.forward} disabled={!forward} onClick={forward}>
          <ChevronRightIcon className="rtl:-scale-x-100" />
        </Button>
      </ButtonGroup>
    </div>
  )
}

function SettingsSidebar({ page, onOpen }: { page: PageId; onOpen: (page: PageId) => void }) {
  const t = useCopy()
  const { setOpenMobile } = useSidebar()
  const [query, setQuery] = React.useState("")
  const q = query.trim().toLowerCase()
  const shown = groups.map((group) => ({ ...group, pages: group.pages.filter((id) => t.pages[id].toLowerCase().includes(q)) }))
  const found = shown.flatMap((group) => group.pages)
  function open(id: PageId) {
    onOpen(id)
    setOpenMobile(false)
  }
  return (
    <>
      <SidebarHeader className="gap-2 md:pt-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="compact" icon={<NavIcon icon={Line.ArrowLeftIcon} />} tooltip={t.exit}>
              <span>{t.exit}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarSearch
          icon={<NavIcon icon={Line.SearchIcon} />}
          placeholder={t.search}
          aria-label={t.search}
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter" && q && found[0]) open(found[0])
          }}
        />
      </SidebarHeader>
      <SidebarContent className="px-2 pb-3">
        <nav aria-label={t.nav}>
          {found.length === 0 ? <p className="px-2 py-1.5 text-sm text-muted-foreground">{t.nothing(query.trim())}</p> : null}
          <SidebarMenu indicator>
            {shown
              .filter((group) => group.pages.length > 0)
              .map((group, i) => (
                <React.Fragment key={group.id}>
                  <li className={i > 0 ? "pt-3" : undefined} role={group.id ? undefined : "none"}>
                    {group.id ? (
                      <SidebarOpenOnly render={<SidebarGroupLabel render={<h2 />} className="h-7" />}>{t.groups[group.id]}</SidebarOpenOnly>
                    ) : null}
                  </li>
                  {group.pages.map((id) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        size="compact"
                        variant="filled"
                        icon={<NavIcon icon={pages[id].line} />}
                        tooltip={t.pages[id]}
                        isActive={id === page}
                        aria-current={id === page ? "page" : undefined}
                        onClick={() => open(id)}
                      >
                        <span>{t.pages[id]}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </React.Fragment>
              ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
    </>
  )
}

/**
 * One setting: its icon in a soft tile, its name, a line on what it changes, and its control at the
 * end. `text` is the name, or the name and that line. The control takes its name from `id`.
 */
function Row({ id, icon, text, children }: { id: string; icon: typeof UserIcon; text: string | string[]; children?: React.ReactNode }) {
  const [name, line] = typeof text === "string" ? [text] : text
  return (
    <Item size="sm">
      <ItemMedia variant="icon">
        <NavIcon icon={icon} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle id={id} className="font-normal">
          {name}
        </ItemTitle>
        {line ? <ItemDescription>{line}</ItemDescription> : null}
      </ItemContent>
      {children ? <ItemActions>{children}</ItemActions> : null}
    </Item>
  )
}

/** Text that is typed: what is saved, and what stands in the field. */
function useDraft(start: string) {
  const [saved, setSaved] = React.useState(start)
  const [value, setValue] = React.useState(start)
  return { value, setValue, changed: value !== saved, undo: () => setValue(saved), save: () => setSaved(value) }
}
type Draft = ReturnType<typeof useDraft>

/** Typed text is saved with a button, which shows once something changed. A switch or a choice saves at once. */
function SaveRow({ draft }: { draft: Draft }) {
  const t = useCopy()
  return (
    <InsetGroupFooter open={draft.changed}>
      <Button variant="outline" size="sm" onClick={draft.undo}>
        {t.undo}
      </Button>
      <Button size="sm" onClick={draft.save}>
        {t.save}
      </Button>
    </InsetGroupFooter>
  )
}

type Look = "compact" | "standard" | "expanded"
type Way = "steer" | "queue" | "interrupt"

const lookIcons = { compact: MinusIcon, standard: ListIcon, expanded: ListTreeIcon }

function ChatPage() {
  const t = useCopy().chat
  const [look, setLook] = React.useState<Look>("compact")
  const [send, setSend] = React.useState("Enter")
  const [way, setWay] = React.useState<Way>("steer")
  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{t.preview}</InsetGroupLabel>
        <InsetGroupContent>
          <ChatPreview look={look} send={send} />
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel id="chat-process">{t.process}</InsetGroupLabel>
        <InsetGroupContent className="p-4">
          <PictureChoices aria-labelledby="chat-process" value={look} onValueChange={setLook} className="grid-cols-3">
            {(Object.keys(t.looks) as Look[]).map((id) => {
              const Icon = lookIcons[id]
              return (
                <PictureChoice key={id} value={id}>
                  <PictureChoiceMedia className="flex h-24 items-center justify-center text-muted-foreground">
                    <Icon className="size-8" strokeWidth={1.5} />
                  </PictureChoiceMedia>
                  <PictureChoiceLabel>
                    {t.looks[id][0]}
                    <PictureChoiceNote>{t.looks[id][1]}</PictureChoiceNote>
                  </PictureChoiceLabel>
                </PictureChoice>
              )
            })}
          </PictureChoices>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupContent>
          <Row id="chat-send" icon={Line.SendIcon} text={t.send}>
            <Segmented size="sm" aria-labelledby="chat-send" value={send} onValueChange={setSend}>
              <SegmentedItem value="Enter">Enter</SegmentedItem>
              <SegmentedItem value="⌘Enter">⌘Enter</SegmentedItem>
            </Segmented>
          </Row>
          <Row id="chat-steer" icon={Line.RouteIcon} text={[t.steer, t.ways[way][1]]}>
            <Segmented size="sm" aria-labelledby="chat-steer" value={way} onValueChange={(next) => setWay(next as Way)}>
              {(Object.keys(t.ways) as Way[]).map((id) => (
                <SegmentedItem key={id} value={id}>
                  {t.ways[id][0]}
                </SegmentedItem>
              ))}
            </Segmented>
          </Row>
          <Row id="chat-original" icon={Line.ImageIcon} text={t.original}>
            <Switch aria-labelledby="chat-original" />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupContent>
          <Row id="chat-notice" icon={Line.BellIcon} text={t.notice}>
            <Switch defaultChecked aria-labelledby="chat-notice" />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
    </>
  )
}

/** A chat that shows what the choices under it change. It is a picture: nothing in it can be pressed. */
function ChatPreview({ look, send }: { look: Look; send: string }) {
  const t = useCopy().chat
  const steps = look === "compact" ? t.steps.slice(-1) : t.steps
  return (
    <div role="img" aria-label={t.preview} className="p-4 sm:px-16">
      <div inert className="flex flex-col gap-4">
        <Message align="end">
          <MessageContent>
            <Bubble align="end" variant="muted">
              <BubbleContent>{t.ask}</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
        <Trace>
          {look === "expanded" ? <Markdown className="text-muted-foreground">{t.reply}</Markdown> : null}
          {steps.map((step) => (
            <TraceLine key={step}>
              <TraceIcon>
                <CircleCheckIcon />
              </TraceIcon>
              <TraceTitle>{step}</TraceTitle>
              <TraceTarget code>README.md</TraceTarget>
            </TraceLine>
          ))}
        </Trace>
        <PromptInput variant="raised" inline onSubmit={() => false} defaultHasText>
          <PromptInputBody>
            <PromptInputTextarea defaultValue={t.draft} aria-label={t.preview} />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <PromptInputButton size="icon-sm" aria-label={t.add}>
                <PlusIcon />
              </PromptInputButton>
            </PromptInputTools>
            <span className="ms-auto flex items-center gap-2">
              <Kbd>{send}</Kbd>
              <PromptInputSubmit />
            </span>
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  )
}

function AccountPage({ nickname }: { nickname: Draft }) {
  const t = useCopy().account
  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{t.profile}</InsetGroupLabel>
        <InsetGroupContent>
          <Row id="account-nickname" icon={Line.UserIcon} text={t.nickname}>
            <Input aria-labelledby="account-nickname" value={nickname.value} onChange={(e) => nickname.setValue(e.target.value)} />
          </Row>
          <SaveRow draft={nickname} />
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel>{t.signIn}</InsetGroupLabel>
        <InsetGroupContent>
          <Row id="account-two" icon={Line.KeyIcon} text={t.two}>
            <Switch aria-labelledby="account-two" />
          </Row>
          <Row id="account-out" icon={Line.LogOutIcon} text={t.out}>
            <Button variant="destructive" size="sm">
              {t.signOut}
            </Button>
          </Row>
        </InsetGroupContent>
      </InsetGroup>
    </>
  )
}

function AccessPage() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = useCopy().access
  const items = Object.entries(machines).map(([value, machine]) => ({ value, label: machineName(machine, lang) }))
  return (
    <>
      <InsetGroup>
        <InsetGroupContent>
          <Row id="access-machine" icon={Line.ServerIcon} text={t.machine}>
            <Choice labelledBy="access-machine" items={items} />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel id="access-mode">{t.mode}</InsetGroupLabel>
        <RadioGroup defaultValue="workspace" aria-labelledby="access-mode">
          <InsetGroupContent>
            {Object.entries(t.modes).map(([value, [name, line]]) => (
              <Item key={value} size="sm" render={<label />}>
                <ItemContent>
                  <ItemTitle className="font-normal">{name}</ItemTitle>
                  <ItemDescription>{line}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <RadioGroupItem value={value} />
                </ItemActions>
              </Item>
            ))}
          </InsetGroupContent>
        </RadioGroup>
        <InsetGroupFootnote>{t.note}</InsetGroupFootnote>
      </InsetGroup>
    </>
  )
}

function ServerPage({ proxy }: { proxy: Draft }) {
  const { server: t, everyone } = useCopy()
  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{t.proxy}</InsetGroupLabel>
        <InsetGroupDescription>{everyone}</InsetGroupDescription>
        <InsetGroupContent>
          <Row id="server-address" icon={Line.LinkIcon} text={t.address}>
            <Input
              aria-labelledby="server-address"
              placeholder={t.system}
              value={proxy.value}
              onChange={(e) => proxy.setValue(e.target.value)}
            />
          </Row>
          <Row id="server-app" icon={Line.ServerIcon} text={t.app}>
            <Switch defaultChecked aria-labelledby="server-app" />
          </Row>
          <Row id="server-agents" icon={Line.BotIcon} text={t.agents}>
            <Switch defaultChecked aria-labelledby="server-agents" />
          </Row>
          <SaveRow draft={proxy} />
        </InsetGroupContent>
        <InsetGroupFootnote>{t.note}</InsetGroupFootnote>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel>{t.api}</InsetGroupLabel>
        <InsetGroupDescription>{everyone}</InsetGroupDescription>
        <InsetGroupContent>
          <Row id="server-api" icon={Line.WebhookIcon} text={t.allow}>
            <Switch defaultChecked aria-labelledby="server-api" />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
    </>
  )
}

function GeneralPage() {
  const t = useCopy().general
  const languages = [
    { value: "system", label: t.system },
    { value: "en", label: "English" },
    { value: "zh", label: "中文" },
  ]
  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{t.app}</InsetGroupLabel>
        <InsetGroupContent>
          <Row id="general-language" icon={Line.LanguagesIcon} text={t.language}>
            <Choice labelledBy="general-language" items={languages} />
          </Row>
          <Row id="general-reset" icon={Line.HistoryIcon} text={t.reset}>
            <AlertDialog>
              <AlertDialogTrigger render={<Button variant="destructive" size="sm" />}>{t.resetAction}</AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t.resetAsk}</AlertDialogTitle>
                  <AlertDialogDescription>{t.resetWhat}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive">{t.resetAction}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </Row>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel>{t.update}</InsetGroupLabel>
        <InsetGroupContent>
          <Row id="general-version" icon={Line.PackageIcon} text={t.version} />
        </InsetGroupContent>
      </InsetGroup>
    </>
  )
}

/** One of a few, saved as it is picked. */
function Choice({ labelledBy, items }: { labelledBy: string; items: { value: string; label: string }[] }) {
  return (
    <Select items={items} defaultValue={items[0].value}>
      <SelectTrigger variant="plain" aria-labelledby={labelledBy}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

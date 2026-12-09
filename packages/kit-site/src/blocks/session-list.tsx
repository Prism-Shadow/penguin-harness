import * as React from "react"
import { MessageCircleIcon, SquarePenIcon } from "lucide-react"
// The session sidebar is PenguinHarness's own: every icon in it, its row menu included, is a Kubai
// line icon sized by NavIcon to match Lucide. The empty pane beside it keeps Lucide.
import {
  ArchiveIcon,
  CalendarClockIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  MessageCircleIcon as KubaiMessageCircleIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  SquarePenIcon as KubaiSquarePenIcon,
  TrashIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"


import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  MotionItem,
  MotionList,
  MotionListGroup,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "Session list grouped by last activity",
    zh: "按最近活动分组的会话列表",
  },
  category: "lists",
  height: 720,
  replaces: "PenguinHarness SessionRow and RowHoverActions",
} as const

type Live = "running" | "waiting" | "unread"
type Session = {
  id: string
  title: { en: string; zh: string }
  time: { en: string; zh: string }
  live?: Live
  scheduled?: boolean
  channel?: boolean
}

const sessions: { group: "pinned" | "today" | "yesterday" | "earlier"; items: Session[] }[] = [
  {
    group: "pinned",
    items: [
      { id: "s1", title: { en: "Release checklist for 0.3", zh: "0.3 版本发布清单" }, time: { en: "09:12", zh: "09:12" }, scheduled: true },
      { id: "s2", title: { en: "Nightly dependency audit", zh: "每晚依赖审计" }, time: { en: "02:00", zh: "02:00" }, live: "running", scheduled: true },
    ],
  },
  {
    group: "today",
    items: [
      { id: "s3", title: { en: "Fix flaky e2e in session list", zh: "修复会话列表里不稳定的端到端测试" }, time: { en: "11:48", zh: "11:48" }, live: "waiting" },
      { id: "s4", title: { en: "Migrate settings forms to Field", zh: "把设置表单迁移到 Field" }, time: { en: "11:02", zh: "11:02" }, live: "running" },
      {
        id: "s5",
        title: {
          en: "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18",
          zh: "排查 Windows 安装程序从 0.2.18 升级后为什么会留下一个空的程序文件夹，以及卸载时是否也会出现同样的问题",
        },
        time: { en: "10:31", zh: "10:31" },
        live: "unread",
        channel: true,
      },
      { id: "s6", title: { en: "Draft the blog post on prompt caching", zh: "起草关于提示词缓存的博客文章" }, time: { en: "08:15", zh: "08:15" } },
    ],
  },
  {
    group: "yesterday",
    items: [
      { id: "s7", title: { en: "Bump Base UI to 1.6", zh: "把 Base UI 升级到 1.6" }, time: { en: "18:40", zh: "18:40" } },
      { id: "s8", title: { en: "Answer the Telegram question about proxies", zh: "回复 Telegram 上关于代理服务器的问题" }, time: { en: "16:05", zh: "16:05" }, channel: true },
    ],
  },
  {
    group: "earlier",
    items: [
      { id: "s9", title: { en: "Translate the docs landing page", zh: "翻译文档首页" }, time: { en: "Mon", zh: "周一" } },
      { id: "s10", title: { en: "Profile the trace view", zh: "分析 Trace 视图的性能" }, time: { en: "Dec 2", zh: "12 月 2 日" } },
    ],
  },
]

const copy = {
  en: {
    title: "Sessions",
    newSession: "New session",
    search: "Search sessions",
    groups: { pinned: "Pinned", today: "Today", yesterday: "Yesterday", earlier: "Earlier" },
    running: "Running",
    waiting: "Waiting for your approval",
    unread: "Unread",
    scheduled: "Runs on a schedule",
    channel: "Relayed to a messaging channel",
    more: "More actions",
    pin: "Pin",
    unpin: "Unpin",
    rename: "Rename",
    archive: "Archive",
    delete: "Delete",
    noMatch: "No sessions match",
    noMatchHint: "Try another word, or clear the search.",
    noneOpen: "No session open",
    noneOpenHint: "Pick one on the left.",
    loading: "Loading the conversation",
  },
  zh: {
    title: "会话",
    newSession: "新建会话",
    search: "搜索会话",
    groups: { pinned: "已置顶", today: "今天", yesterday: "昨天", earlier: "更早" },
    running: "运行中",
    waiting: "等待审批",
    unread: "未读",
    scheduled: "按计划运行",
    channel: "已转发到消息频道",
    more: "更多操作",
    pin: "置顶",
    unpin: "取消置顶",
    rename: "重命名",
    archive: "归档",
    delete: "删除",
    noMatch: "没有匹配的会话",
    noMatchHint: "换个词试试，或清空搜索。",
    noneOpen: "没有打开的会话",
    noneOpenHint: "从左侧选一个。",
    loading: "正在载入对话",
  },
}

/** The live state's box: always reserved, so the title does not move when a run starts or ends. */
function LiveMark({ live, t }: { live?: Live; t: (typeof copy)["en"] }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      {live === "running" ? (
        <NavIcon icon={LoaderCircleIcon} data-slot="spinner" role="status" aria-hidden={false} aria-label={t.running} box={14} className="animate-spin" />
      ) : live === "waiting" ? (
        <>
          <NavIcon icon={CircleAlertIcon} box={14} className="text-warning" />
          <span className="sr-only">{t.waiting}</span>
        </>
      ) : live === "unread" ? (
        <>
          <span className="bg-info size-2 rounded-full" aria-hidden />
          <span className="sr-only">{t.unread}</span>
        </>
      ) : null}
    </span>
  )
}

function SessionRow({
  session,
  active,
  pinned,
  onSelect,
  onPin,
  onRemove,
  t,
  lang,
}: {
  session: Session
  active: boolean
  pinned: boolean
  onSelect: () => void
  onPin: () => void
  onRemove: () => void
  t: (typeof copy)["en"]
  lang: "en" | "zh"
}) {
  const title = session.title[lang]
  return (
    // A row that is archived or deleted fades out while the rows below close up; a pinned row
    // travels to the Pinned group (DESIGN.md §Motion).
    <MotionItem layoutId={session.id} render={<SidebarMenuItem />}>
      <SidebarMenuButton isActive={active} onClick={onSelect} className="max-md:pe-8">
        <LiveMark live={session.live} t={t} />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {session.channel ? (
          <>
            <NavIcon icon={KubaiMessageCircleIcon} box={14} className="text-muted-foreground" />
            <span className="sr-only">{t.channel}</span>
          </>
        ) : null}
        {session.scheduled ? (
          <>
            <NavIcon icon={CalendarClockIcon} box={14} className="text-muted-foreground" />
            <span className="sr-only">{t.scheduled}</span>
          </>
        ) : null}
        {/* The time stands at the row's end; on hover or focus the menu button takes its place. */}
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums transition-opacity md:group-focus-within/menu-item:opacity-0 md:group-hover/menu-item:opacity-0 md:group-has-aria-expanded/menu-item:opacity-0">
          {session.time[lang]}
        </span>
      </SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger render={<SidebarMenuAction showOnHover aria-label={t.more} />}>
          <NavIcon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start">
          <DropdownMenuItem onClick={onPin}>
            {pinned ? <NavIcon icon={PinOffIcon} /> : <NavIcon icon={PinIcon} />}
            {pinned ? t.unpin : t.pin}
          </DropdownMenuItem>
          <DropdownMenuItem>
            <NavIcon icon={PencilIcon} />
            {t.rename}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onRemove}>
            <NavIcon icon={ArchiveIcon} />
            {t.archive}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <NavIcon icon={TrashIcon} />
            {t.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </MotionItem>
  )
}

export default function SessionList() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [active, setActive] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState("")
  const [list, setList] = React.useState(sessions)
  // Rows that appear or go because of what the person typed change at once; only the list's own
  // changes (new, archived, pinned) move.
  const [typing, setTyping] = React.useState(false)
  const created = React.useRef(0)
  const q = query.trim().toLowerCase()
  const groups = list
    .map((g) => ({ ...g, items: g.items.filter((s) => !q || s.title[lang].toLowerCase().includes(q)) }))
    .filter((g) => g.items.length > 0)
  const current = list.flatMap((g) => g.items).find((s) => s.id === active)

  const remove = (id: string) => {
    setTyping(false)
    drop(id)
  }
  const drop = (id: string) => setList((l) => l.map((g) => ({ ...g, items: g.items.filter((s) => s.id !== id) })))
  // Pinning moves a session to the end of Pinned; unpinning puts it at the top of Today.
  const togglePin = (id: string) => {
    setTyping(false)
    setList((l) => {
      const session = l.flatMap((g) => g.items).find((s) => s.id === id)
      if (!session) return l
      const pinned = l.find((g) => g.group === "pinned")?.items.some((s) => s.id === id)
      return l.map((g) => {
        const items = g.items.filter((s) => s.id !== id)
        if (g.group === "pinned" && !pinned) return { ...g, items: [...items, session] }
        if (g.group === "today" && pinned) return { ...g, items: [session, ...items] }
        return { ...g, items }
      })
    })
  }
  const create = () => {
    setTyping(false)
    const id = `new-${created.current++}`
    const now = new Date()
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
    setList((l) =>
      l.map((g) =>
        g.group === "today"
          ? { ...g, items: [{ id, title: { en: "New session", zh: "新会话" }, time: { en: time, zh: time } }, ...g.items] }
          : g
      )
    )
    setActive(id)
  }

  return (
    <SidebarProvider className="min-h-svh" style={{ "--sidebar-width": "19rem" } as React.CSSProperties}>
      <Sidebar collapsible="none" className="h-svh border-e max-md:w-full">
        <SidebarHeader className="gap-2">
          <div className="flex items-center justify-between gap-2 ps-2">
            <h1 className="text-sm font-semibold">{t.title}</h1>
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.newSession} onClick={create} />}>
                <NavIcon icon={KubaiSquarePenIcon} />
              </TooltipTrigger>
              <TooltipContent>{t.newSession}</TooltipContent>
            </Tooltip>
          </div>
          <InputGroup className="h-8">
            <InputGroupAddon>
              <NavIcon icon={SearchIcon} />
            </InputGroupAddon>
            <InputGroupInput value={query} onChange={(e) => {
                setTyping(true)
                setQuery(e.target.value)
              }} placeholder={t.search} aria-label={t.search} />
          </InputGroup>
        </SidebarHeader>
        <SidebarContent className="relative">
          {groups.length === 0 ? (
            <Empty className="border-0">
              <EmptyHeader>
                <EmptyTitle>{t.noMatch}</EmptyTitle>
                <EmptyDescription>{t.noMatchHint}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <MotionListGroup>
              {/* The groups move too: a group label slides down as a pinned row arrives above it. */}
              <MotionList animate={!typing}>
              {groups.map((g) => (
                <MotionItem key={g.group} render={<SidebarGroup />}>
                  <SidebarGroupLabel>{t.groups[g.group]}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu className="relative">
                      {/* Filtering as the person types is instant: no motion on keystrokes. */}
                      <MotionList animate={!typing}>
                        {g.items.map((s) => (
                          <SessionRow
                            key={s.id}
                            session={s}
                            active={s.id === active}
                            pinned={g.group === "pinned"}
                            onSelect={() => setActive(s.id)}
                            onPin={() => togglePin(s.id)}
                            onRemove={() => remove(s.id)}
                            t={t}
                            lang={lang}
                          />
                        ))}
                      </MotionList>
                    </SidebarMenu>
                  </SidebarGroupContent>
                </MotionItem>
              ))}
              </MotionList>
            </MotionListGroup>
          )}
        </SidebarContent>
      </Sidebar>
      <main className="flex min-w-0 flex-1 flex-col max-md:hidden">
        {current ? (
          <>
            <header className="flex h-12 shrink-0 items-center border-b px-4">
              <h2 className="truncate text-sm font-medium" title={current.title[lang]}>
                {current.title[lang]}
              </h2>
            </header>
            {/* A demo has no conversation to show: the pane holds its place as shadcn's blocks do. */}
            <div role="status" aria-label={t.loading} className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
              <Skeleton className="h-10 w-2/3 self-end rounded-[22px]" />
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-3/5" />
              </div>
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          </>
        ) : (
          <Empty className="flex-1 border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageCircleIcon />
              </EmptyMedia>
              <EmptyTitle>{t.noneOpen}</EmptyTitle>
              <EmptyDescription>{t.noneOpenHint}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={create}>
                <SquarePenIcon />
                {t.newSession}
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </main>
    </SidebarProvider>
  )
}

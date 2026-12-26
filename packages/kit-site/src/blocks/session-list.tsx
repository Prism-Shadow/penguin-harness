import * as React from "react"
import {
  AlarmClockIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  MessageSquareDotIcon,
  MoreHorizontalIcon,
  PinIcon,
  SearchIcon,
  SendIcon,
  SlidersIcon,
  SquarePenIcon,
} from "kubai-icons-react/line"

import {
  Button,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderTitle,
  cn,
  ConfirmDialog,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyHeader,
  EmptyTitle,
  MotionItem,
  MotionList,
  MotionListGroup,
  SearchInput,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import { NavIcon } from "../site/nav-icon"

import { projects, sessionDay, sessionList, sessions, type Session } from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "Chat list grouped by workspace or time, with its menus",
    zh: "按工作区或时间分组的对话列表，带右键菜单",
  },
  category: "lists",
  height: 720,
  replaces: "The Web App's chat list (library/session/src/web/session-list)",
}

type GroupBy = "workspace" | "time"
/** A chat of the shared list, or a new one, which has no more than its title. */
type Chat = Pick<Session, "id" | "title" | "project"> & Partial<Session>

const copy = {
  en: {
    chats: "Workspaces",
    recent: "Recent",
    newChat: "New chat",
    options: "List options",
    search: "Search chats",
    noMatch: "No matching chats",
    groupBy: "Group by",
    by: { workspace: "Workspace", time: "Time" },
    times: { day: "Past day", month: "Past month" },
    marks: {
      waiting: "Waiting for your approval",
      running: "Running",
      unread: "New reply",
      scheduled: "Runs on a schedule",
      channel: "Relayed to a messaging channel",
      pinned: "Pinned",
    },
    more: "More actions",
    pin: "Pin",
    unpin: "Unpin",
    copyId: "Copy ID",
    archive: "Archive",
    delete: "Delete",
    deleteAsk: (title: string) => `Delete “${title}”?`,
    deleteWhat: "Its messages are deleted. Files in the workspace stay.",
  },
  zh: {
    chats: "工作区",
    recent: "最近",
    newChat: "新建对话",
    options: "列表选项",
    search: "搜索对话",
    noMatch: "没有匹配的对话",
    groupBy: "分组方式",
    by: { workspace: "工作区", time: "时间" },
    times: { day: "近一天", month: "近一月" },
    marks: {
      waiting: "等你审批",
      running: "运行中",
      unread: "运行结束，未读",
      scheduled: "有待触发的定时任务",
      channel: "已转发到消息频道",
      pinned: "已置顶",
    },
    more: "更多操作",
    pin: "置顶",
    unpin: "取消置顶",
    copyId: "复制 ID",
    archive: "归档",
    delete: "删除",
    deleteAsk: (title: string) => `删除「${title}」？`,
    deleteWhat: "对话里的消息会被删除，工作区里的文件保留。",
  },
}

function useCopy() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  return { lang, t: copy[lang] } as const
}

export default function SessionList() {
  const { lang, t } = useCopy()
  const [chats, setChats] = React.useState<Chat[]>(sessionList)
  const [pinned, setPinned] = React.useState<string[]>([sessions.releaseChecklist.id])
  const [open, setOpen] = React.useState<string>(sessions.uploadTest.id)
  const [groupBy, setGroupBy] = React.useState<GroupBy>("workspace")
  // Null while the search field is closed.
  const [query, setQuery] = React.useState<string | null>(null)
  const [deleting, setDeleting] = React.useState<Chat | null>(null)
  const created = React.useRef(0)
  const current = chats.find((chat) => chat.id === open)

  const q = (query ?? "").trim().toLowerCase()
  const found = chats.filter((chat) => chat.title[lang].toLowerCase().includes(q))
  const groups =
    groupBy === "workspace"
      ? projects.map((name) => ({ id: name, name, chats: found.filter((chat) => chat.project === name) }))
      : (["day", "month"] as const).map((id) => ({
          id,
          name: t.times[id],
          chats: found.filter((chat) => (!chat.when || sessionDay(chat as Session) === "today") === (id === "day")),
        }))

  function create() {
    const id = `new-${created.current++}`
    setChats([{ id, title: { en: "New chat", zh: "新对话" }, project: current?.project ?? projects[0] }, ...chats])
    setOpen(id)
  }

  /** What a chat's menu does. */
  function act(chat: Chat, action: ActionId) {
    if (action === "pin") setPinned(pinned.includes(chat.id) ? pinned.filter((id) => id !== chat.id) : [...pinned, chat.id])
    if (action === "copyId") void navigator.clipboard?.writeText(chat.id)
    if (action === "archive") setChats(chats.filter((c) => c.id !== chat.id))
    if (action === "delete") setDeleting(chat)
  }

  return (
    <SidebarProvider className="min-h-svh" style={{ "--sidebar-width": "20rem" } as React.CSSProperties}>
      <Sidebar collapsible="none" className="h-svh border-e max-md:w-full">
        <SidebarContent className="pt-1">
          <SidebarGroup className="py-0">
            <div className="flex h-8 items-center gap-1 pt-1 text-muted-foreground">
              {query === null ? (
                <SidebarGroupLabel render={<h2 />} className="h-7 flex-1">
                  {groupBy === "workspace" ? t.chats : t.recent}
                </SidebarGroupLabel>
              ) : (
                <SearchInput
                  autoFocus
                  size="sm"
                  className="flex-1"
                  placeholder={t.search}
                  aria-label={t.search}
                  value={query}
                  onValueChange={setQuery}
                  onBlur={() => query === "" && setQuery(null)}
                />
              )}
              <Tooltip>
                <TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label={t.newChat} onClick={create} />}>
                  <NavIcon icon={SquarePenIcon} />
                </TooltipTrigger>
                <TooltipContent>{t.newChat}</TooltipContent>
              </Tooltip>
              <ListOptions groupBy={groupBy} onGroupBy={setGroupBy} onSearch={() => setQuery("")} />
            </div>
            {found.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{t.noMatch}</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : null}
            {/* The groups share one `MotionListGroup`: grouped another way, a row travels to its new place. */}
            <MotionListGroup>
              {groups
                .filter((group) => group.chats.length > 0)
                .map((group) => (
                  <Group key={group.id} name={group.name} folder={groupBy === "workspace"}>
                    {/* The list moves as a chat comes, goes or is pinned, and never while somebody types. */}
                    <MotionList animate={query === null}>
                      {[...group.chats]
                        .sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)))
                        .map((chat) => (
                          <ChatRow
                            key={chat.id}
                            chat={chat}
                            active={chat.id === open}
                            pinned={pinned.includes(chat.id)}
                            onOpen={() => setOpen(chat.id)}
                            onAct={(action) => act(chat, action)}
                          />
                        ))}
                    </MotionList>
                  </Group>
                ))}
            </MotionListGroup>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
      <main className="flex min-w-0 flex-1 flex-col max-md:hidden">
        <ChatHeader>
          <ChatHeaderContent>
            <ChatHeaderTitle>{current?.title[lang]}</ChatHeaderTitle>
          </ChatHeaderContent>
        </ChatHeader>
      </main>
      <ConfirmDialog
        open={deleting !== null}
        title={t.deleteAsk(deleting?.title[lang] ?? "")}
        description={t.deleteWhat}
        confirmLabel={t.delete}
        variant="destructive"
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          setChats(chats.filter((chat) => chat !== deleting))
          setDeleting(null)
        }}
      />
    </SidebarProvider>
  )
}

/** How the list is grouped, and its search. The field takes the heading's place, so the list keeps still. */
function ListOptions({ groupBy, onGroupBy, onSearch }: { groupBy: GroupBy; onGroupBy: (by: GroupBy) => void; onSearch: () => void }) {
  const { t } = useCopy()
  // Closed by the search row, the menu leaves the focus to the field that row opened.
  const searching = React.useRef(false)
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={t.options} />} />}>
          <NavIcon icon={SlidersIcon} />
        </TooltipTrigger>
        <TooltipContent>{t.options}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-52"
        finalFocus={() => {
          const keep = !searching.current
          searching.current = false
          return keep
        }}
      >
        <DropdownMenuItem
          onClick={() => {
            searching.current = true
            onSearch()
          }}
        >
          <NavIcon icon={SearchIcon} />
          {t.search}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t.groupBy}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={groupBy} onValueChange={onGroupBy}>
            <DropdownMenuRadioItem value="workspace" closeOnClick>
              <NavIcon icon={FolderIcon} />
              {t.by.workspace}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="time" closeOnClick>
              <NavIcon icon={CalendarIcon} />
              {t.by.time}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A group folds by its name: a workspace has its folder in front, a stretch of time a chevron at the end. */
function Group({ name, folder, children }: { name: string; folder: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(true)
  return (
    <section aria-label={name} className="pb-0.5">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            size="compact"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            icon={folder ? <NavIcon icon={open ? FolderOpenIcon : FolderIcon} /> : undefined}
          >
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {folder ? null : <NavIcon icon={open ? ChevronDownIcon : ChevronRightIcon} box={14} className="text-muted-foreground" />}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      {open ? (
        <SidebarMenu compact className="relative pt-0.5">
          {children}
        </SidebarMenu>
      ) : null}
    </section>
  )
}

type ActionId = "pin" | "copyId" | "archive" | "delete"

/** A chat's actions, in the menu of its "…" button and of a right click. Words only; each has its letter. */
const actions: { id: ActionId; hotkey: string; last?: boolean }[] = [
  { id: "pin", hotkey: "P" },
  { id: "copyId", hotkey: "C", last: true },
  { id: "archive", hotkey: "A" },
  { id: "delete", hotkey: "Backspace" },
]

function ChatRow({
  chat,
  active,
  pinned,
  onOpen,
  onAct,
}: {
  chat: Chat
  active: boolean
  pinned: boolean
  onOpen: () => void
  onAct: (action: ActionId) => void
}) {
  const { lang, t } = useCopy()
  const mark = markOf(chat, pinned)
  const items = (Item: typeof DropdownMenuItem | typeof ContextMenuItem, Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator) =>
    actions.map(({ id, hotkey, last }) => (
      <React.Fragment key={id}>
        <Item hotkey={hotkey} variant={id === "delete" ? "destructive" : "default"} onClick={() => onAct(id)}>
          {id === "pin" && pinned ? t.unpin : t[id]}
        </Item>
        {last ? <Separator /> : null}
      </React.Fragment>
    ))
  return (
    <ContextMenu>
      <MotionItem layoutId={chat.id} render={<SidebarMenuItem />}>
        <ContextMenuTrigger
          render={
            <SidebarMenuButton
              size="compact"
              isActive={active}
              aria-current={active ? "page" : undefined}
              icon={null}
              onClick={onOpen}
              className="max-md:pe-8 md:pe-1 pointer-coarse:pe-10"
            />
          }
        >
          <span className={cn("min-w-0 flex-1 truncate", chat.unread ? "font-semibold" : !active && "text-sidebar-foreground/80")}>
            {chat.title[lang]}
          </span>
          {mark ? <Mark mark={mark} /> : null}
        </ContextMenuTrigger>
        {/* The button stands before the mark, in room the title leaves free. On a phone it is always there, after it. */}
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuAction showOnHover aria-label={t.more} className={mark && "md:end-8 pointer-coarse:end-0"} />}>
            <NavIcon icon={MoreHorizontalIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-48">
            {items(DropdownMenuItem, DropdownMenuSeparator)}
          </DropdownMenuContent>
        </DropdownMenu>
      </MotionItem>
      <ContextMenuContent className="w-48">{items(ContextMenuItem, ContextMenuSeparator)}</ContextMenuContent>
    </ContextMenu>
  )
}

type MarkId = keyof typeof copy.en.marks

/** A row has room for one mark: the most urgent thing there is to say. */
function markOf(chat: Chat, pinned: boolean): MarkId | undefined {
  if (chat.status === "waiting" || chat.status === "running") return chat.status
  if (chat.unread) return "unread"
  if (chat.scheduled) return "scheduled"
  if (chat.channel) return "channel"
  return pinned ? "pinned" : undefined
}

function Mark({ mark }: { mark: MarkId }) {
  const { t } = useCopy()
  const icon = {
    waiting: <StatusIcon status="pending" />,
    running: <StatusIcon status="running" />,
    unread: <NavIcon icon={MessageSquareDotIcon} box={14} className="text-info" />,
    scheduled: <NavIcon icon={AlarmClockIcon} box={14} className="text-muted-foreground" />,
    channel: <NavIcon icon={SendIcon} box={14} className="text-muted-foreground" />,
    pinned: <NavIcon icon={PinIcon} box={14} className="text-muted-foreground" />,
  }[mark]
  return (
    <span role="img" aria-label={t.marks[mark]} className="ms-2 flex w-5 shrink-0 justify-center md:pointer-fine:ms-8">
      {icon}
    </span>
  )
}

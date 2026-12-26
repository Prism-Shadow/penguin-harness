import * as React from "react"
import {
  ArchiveIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CirclePauseIcon,
  ClockIcon,
  FileDiffIcon,
  FilePenIcon,
  FilterIcon,
  FolderGitIcon,
  LayoutGridIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SearchXIcon,
  ServerIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  WifiOffIcon,
  XIcon,
} from "lucide-react"
// PenguinHarness's sidebar toggle is a Kubai icon, as in the sidebar it belongs to.
import { SidebarIcon } from "kubai-icons-react/line"
import { NavIcon } from "./nav-icon"
import {
  Alert,
  AlertAction,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  Badge,
  Bubble as KitBubble,
  BubbleContent,
  Button,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  cn,
  CopyButton,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Kbd,
  KbdGroup,
  CodeBlock,
  CodeBlockContent,
  LogView,
  LogViewContent,
  LogViewHeader,
  LogViewTitle,
  Message,
  MessageContent,
  Progress,
  PromptInputButton,
  ProgressLabel,
  ProgressValue,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  Status,
  Truncate,
} from "@prismshadow/penguin-kit"

import { dialogSurface, floating, Line, Pin, Rows, scrim, StaticToast, useDemo, useT } from "./pattern-art"
import { machineName, machines, models, projects, sessionList, sessions, tokenRefresh, type SessionId } from "../blocks/demo-data"
import { Composer as AgentComposer, UserSays } from "./pattern-art-agent/common"
import { ThumbCard } from "./pattern-thumb"

/**
 * The pictures of the General pattern pages written after the first three (forms, empty states,
 * loading, degraded service, disabled and read-only, destructive actions, status, search and
 * filter, keyboard shortcuts, onboarding, long content). The same rules as pattern-art.tsx: kit
 * components, fully drawn at load, copy in both languages.
 */

type T = (en: string, zh: string) => string

/* -------------------------------------------------------------------------------------------- */
/* Shared parts                                                                                  */
/* -------------------------------------------------------------------------------------------- */

/** A hero's frame for numbered pins: room on the left for the pins, at every width. */
function PinFrame({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={cn("relative w-full max-w-md pl-8 text-sm", className)}>{children}</div>
}

/** Something on a pinned hero with its number to the left. `depth` is how many 16px card paddings
 *  sit between it and the frame's edge. */
function Pinned({
  n,
  depth = 0,
  at = "center",
  className,
  children,
}: {
  n: number
  depth?: 0 | 1
  at?: "center" | "top"
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div className={cn("relative", className)}>
      {children}
      <Pin n={n} className={cn(depth ? "-left-12" : "-left-8", at === "center" ? "top-1/2 -translate-y-1/2" : "top-0.5")} />
    </div>
  )
}

/** A hero that switches between states: the switcher on top, every state in one grid cell so a
 *  switch moves nothing (DESIGN.md §Density and spacing), and one caption line under it. */
function StateHero({
  label,
  states,
  width = "max-w-md",
}: {
  label: string
  states: { id: string; label: string; caption: string; node: React.ReactNode }[]
  width?: string
}) {
  const [id, setId] = React.useState(states[0].id)
  const current = states.find((s) => s.id === id) ?? states[0]
  return (
    <div className="flex w-full flex-col items-center gap-5 self-start">
      <Segmented size="sm" value={id} onValueChange={(v) => setId(v as string)} aria-label={label} className="max-w-full overflow-x-auto">
        {states.map((s) => (
          <SegmentedItem key={s.id} value={s.id} className="shrink-0 whitespace-nowrap">
            {s.label}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className={cn("grid w-full grid-cols-[minmax(0,1fr)]", width)}>
        {states.map((s) => (
          <div
            key={s.id}
            className={cn("col-start-1 row-start-1 flex min-w-0 items-center", s.id !== id && "invisible")}
            inert={s.id !== id}
            aria-hidden={s.id !== id || undefined}
          >
            {s.node}
          </div>
        ))}
      </div>
      <p className="text-muted-foreground min-h-[2lh] text-center text-sm text-pretty break-keep">{current.caption}</p>
    </div>
  )
}

/** A card with a header row, the frame most pictures draw in. */
function Panel({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: React.ReactNode
  action?: React.ReactNode
  children?: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <div className={cn("bg-card relative w-full overflow-hidden rounded-xl border text-xs", className)}>
      {title ? (
        <div className="flex min-h-10 items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-sm font-medium">{title}</span>
          {action}
        </div>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </div>
  )
}

/** A row of a session list. `wrap`: when the row cannot hold the title and the end slot side by
 *  side, the end slot goes under the title as a second line, so neither is cut. */
function Row({ children, end, wrap, className }: { children?: React.ReactNode; end?: React.ReactNode; wrap?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-h-9 items-center justify-between border-b px-3 py-2 last:border-b-0",
        wrap ? "flex-wrap gap-x-3 gap-y-0.5" : "gap-3",
        className
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      {/* The end slot keeps its width: a status word is never cut, the title truncates instead. */}
      {end ? <span className="flex shrink-0 items-center whitespace-nowrap">{end}</span> : null}
    </div>
  )
}

/** demo-data's sessions a list shows, newest first. */
const listed = ["fixFlaky", "migrate", "releaseNotes"] as const satisfies readonly SessionId[]
/** demo-data's finished sessions, newest first: what a person archives or deletes. */
const finished = ["releaseNotes", "auditImporter", "dependencyAudit"] as const satisfies readonly SessionId[]

/** A menu drawn in place: the kit's menu look, without the popup. */
function StaticMenu({ items, className }: { items: { label: string; keys?: string[]; disabled?: boolean }[]; className?: string }) {
  return (
    <div className={cn(floating, "flex min-w-44 flex-col rounded-lg p-1 text-xs", className)}>
      {items.map((it) => (
        <span key={it.label} className={cn("flex min-h-7 items-center justify-between gap-6 rounded-md px-2", it.disabled && "opacity-50")}>
          {it.label}
          {it.keys ? <span className="text-muted-foreground ml-auto text-xs">{it.keys.join(it.keys.some((k) => k.length > 1) ? "+" : "")}</span> : null}
        </span>
      ))}
    </div>
  )
}

/** A tooltip drawn in place. */
function StaticTooltip({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span data-slot="tooltip-content" className={cn("bg-foreground text-background inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs whitespace-nowrap", className)}>
      {children}
    </span>
  )
}

/** A dialog over a scene. Over a session list (`onRow`) the dialog's top edge sits on the rule
 *  under the first row (the panel's 2.5rem header plus one 2.25rem row), never through a row's
 *  text, and the scene grows when the dialog runs past the list. */
function ModalOver({ children, over, className, onRow }: { children?: React.ReactNode; over: React.ReactNode; className?: string; onRow?: boolean }) {
  if (onRow)
    return (
      <div className={cn("relative grid w-full grid-cols-[minmax(0,1fr)]", className)}>
        <div className="col-start-1 row-start-1 flex">{children}</div>
        <span className={cn(scrim, "rounded-xl")} />
        <div className="relative col-start-1 row-start-1 flex items-start justify-center px-4 pt-19 pb-4">{over}</div>
      </div>
    )
  return (
    <div className={cn("relative w-full", className)}>
      {children}
      <span className={cn(scrim, "rounded-xl")} />
      <div className="absolute inset-0 flex items-center justify-center p-4">{over}</div>
    </div>
  )
}

function AlertCard({ title, body, children, className }: { title: string; body?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn(dialogSurface, "flex w-full max-w-72 flex-col gap-2 rounded-xl p-3 text-xs", className)}>
      <span className="text-sm font-medium text-pretty">{title}</span>
      {body ? <span className="text-muted-foreground text-pretty">{body}</span> : null}
      {children}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Forms                                                                                         */
/* -------------------------------------------------------------------------------------------- */

function FormsHero() {
  const t = useT()
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 flex flex-col gap-4 rounded-xl p-4 ring-1">
        <span className="font-heading text-base font-medium">{t("Add a provider", "添加 Provider")}</span>
        <Field>
          <FieldLabel>{t("Name", "名称")}</FieldLabel>
          <Input defaultValue="OpenRouter" tabIndex={-1} readOnly />
        </Field>
        <Field>
          <FieldLabel>{t("API key", "API 密钥")}</FieldLabel>
          <Pinned n={1} depth={1}>
            <FieldDescription className="break-keep">{t("Starts with ", "以 ")}<code className="font-mono">sk-or-</code>{t(". Stored on this machine only.", " 开头，只保存在本机上。")}</FieldDescription>
          </Pinned>
          <Input aria-invalid defaultValue="or-v1-8f2c" tabIndex={-1} readOnly lang="en" />
          <Pinned n={2} depth={1}>
            <FieldError className="text-pretty">
              {t("This key is missing ", "密钥开头缺少 ")}<code className="font-mono">sk-</code>{t(" at the start. Copy the whole key from the OpenRouter console.", "。请从 OpenRouter 控制台复制完整的密钥。")}
            </FieldError>
          </Pinned>
        </Field>
        <Field>
          <Pinned n={3} depth={1}>
            <FieldLabel>
              {t("Base URL", "Base URL")} <span className="text-muted-foreground font-normal">{t("(optional)", "（可选）")}</span>
            </FieldLabel>
          </Pinned>
          <Input tabIndex={-1} readOnly lang="en" />
        </Field>
        <Pinned n={4} depth={1} className="flex justify-end gap-2">
          <Button size="sm" variant="outline" tabIndex={-1}>
            {t("Cancel", "取消")}
          </Button>
          <Button size="sm" tabIndex={-1}>
            {t("Add provider", "添加 Provider")}
          </Button>
        </Pinned>
      </div>
    </PinFrame>
  )
}

function PortField({ error }: { error: string }) {
  const t = useT()
  return (
    <Panel bodyClassName="p-3">
      <Field>
        <FieldLabel>{t("Port", "端口")}</FieldLabel>
        <Input aria-invalid defaultValue="80800" tabIndex={-1} readOnly />
        <FieldError className="text-pretty">{error}</FieldError>
      </Field>
    </Panel>
  )
}

function MachineForm({ submitted }: { submitted: boolean }) {
  const t = useT()
  return (
    <Panel bodyClassName="flex flex-col gap-3 p-3">
      <Field>
        <FieldLabel>{t("Machine name", "机器名称")}</FieldLabel>
        <Input aria-invalid={submitted || undefined} tabIndex={-1} readOnly />
        {submitted ? <FieldError className="break-keep">{t("Enter a name for the machine.", "请填写机器名称。")}</FieldError> : null}
      </Field>
      <span className="flex justify-end">
        <Button size="sm" disabled={!submitted} tabIndex={-1}>
          {t("Connect machine", "连接机器")}
        </Button>
      </span>
    </Panel>
  )
}

const formsArt: Record<string, () => React.ReactNode> = {
  "forms-error-fix": function FormsErrorFix() {
    const t = useT()
    return <PortField error={t("Enter a port from 1 to 65535.", "请输入 1 到 65535 之间的端口。")} />
  },
  "forms-error-vague": function FormsErrorVague() {
    const t = useT()
    return <PortField error={t("Invalid value.", "值无效。")} />
  },
  "forms-submit-enabled": () => <MachineForm submitted />,
  "forms-submit-disabled": () => <MachineForm submitted={false} />,
  "forms-hint-visible": function FormsHintVisible() {
    const t = useT()
    return (
      <Panel bodyClassName="p-3">
        <Field>
          <FieldLabel>{t("Agent ID", "Agent ID")}</FieldLabel>
          <FieldDescription className="break-keep">{t("2–64 lowercase letters, digits or dashes. Can’t be changed later.", "2–64 位小写字母、数字或连字符，创建后不可修改。")}</FieldDescription>
          <Input defaultValue="review-bot" tabIndex={-1} readOnly lang="en" />
        </Field>
      </Panel>
    )
  },
  "forms-hint-placeholder": function FormsHintPlaceholder() {
    const t = useT()
    return (
      <Panel bodyClassName="p-3">
        <Field>
          <FieldLabel>{t("Agent ID", "Agent ID")}</FieldLabel>
          {/* The rule left with the first key, so the person typed a name it rejects, and only
              learns the rule from the error. */}
          <Input aria-invalid defaultValue="Review Bot" tabIndex={-1} readOnly lang="en" />
          <FieldError className="break-keep">{t("Use lowercase letters, digits or dashes.", "只能用小写字母、数字或连字符。")}</FieldError>
        </Field>
      </Panel>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Empty states                                                                                  */
/* -------------------------------------------------------------------------------------------- */

function EmptyBlock({
  icon,
  title,
  action,
  className,
}: {
  icon: React.ReactNode
  title: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <Empty className={cn("gap-3 p-6", className)}>
      <EmptyHeader className="gap-2">
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle className="text-sm text-pretty break-keep">{title}</EmptyTitle>
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  )
}

function SessionsSearch({ query }: { query: string }) {
  const t = useT()
  return (
    <div className="border-b p-2">
      <SearchInput defaultValue={query} aria-label={t("Search chats", "搜索对话")} tabIndex={-1} readOnly className="h-7 text-xs" />
    </div>
  )
}

function EmptyHero() {
  const t = useT()
  return (
    <StateHero
      label={t("Kind of empty", "空状态的类型")}
      states={[
        {
          id: "first",
          label: t("First use", "首次使用"),
          caption: t("The action that creates the first one.", "给出创建第一项的操作。"),
          node: (
            <Panel title={t("Chats", "对话")} className="flex min-h-60 flex-col" bodyClassName="flex flex-1 flex-col">
              {/* The body fills the card and centres the empty state, as "All done" does. */}
              <EmptyBlock
                className="flex-1"
                icon={<MessageSquarePlusIcon />}
                title={t("No chats yet", "还没有对话")}
                action={
                  <Button size="sm" tabIndex={-1}>
                    <PlusIcon data-icon="inline-start" />
                    {t("New chat", "新建对话")}
                  </Button>
                }
              />
            </Panel>
          ),
        },
        {
          id: "results",
          label: t("No results", "无结果"),
          caption: t("What was searched, and a way back.", "说明搜了什么，并给出退路。"),
          node: (
            <Panel title={t("Chats", "对话")} className="flex min-h-60 flex-col" bodyClassName="flex flex-1 flex-col">
              <SessionsSearch query="deploy" />
              <EmptyBlock
                className="flex-1"
                icon={<SearchXIcon />}
                title={t("No chats match “deploy”", "没有对话匹配「deploy」")}
                action={
                  <Button size="sm" variant="outline" tabIndex={-1}>
                    {t("Clear search", "清除搜索")}
                  </Button>
                }
              />
            </Panel>
          ),
        },
        {
          id: "done",
          label: t("All done", "全部完成"),
          caption: t("Nothing to do, and nothing to add.", "没有待办，也无需添加。"),
          node: (
            <Panel title={t("Waiting for approval", "等待审批")} className="flex min-h-60 flex-col" bodyClassName="flex flex-1 flex-col">
              {/* The body fills the card, so the empty state sits in its middle. */}
              <EmptyBlock className="flex-1" icon={<CircleCheckIcon />} title={t("Nothing is waiting for you", "没有需要你处理的事")} />
            </Panel>
          ),
        },
      ]}
    />
  )
}

const emptyArt: Record<string, () => React.ReactNode> = {
  "empty-one-line": function EmptyOneLine() {
    const t = useT()
    return (
      <Panel title={t("Apps", "应用")}>
        <EmptyBlock
          icon={<LayoutGridIcon />}
          title={t("No apps yet", "还没有应用")}
          action={
            <Button size="sm" tabIndex={-1}>
              {t("Build an app", "构建应用")}
            </Button>
          }
        />
      </Panel>
    )
  },
  "empty-essay": function EmptyEssay() {
    const t = useT()
    return (
      <Panel title={t("Apps", "应用")}>
        <Empty className="gap-2 p-5">
          <EmptyHeader className="gap-2">
            <EmptyMedia variant="icon">
              <LayoutGridIcon />
            </EmptyMedia>
            <EmptyTitle className="text-sm">{t("No apps yet", "还没有应用")}</EmptyTitle>
            <p className="text-muted-foreground text-xs text-pretty">
              {t(
                "A workbench is a page an agent hosts beside the chat. Apps are built from workbenches, and each one runs in its own session with its own tools.",
                "工作台是 Agent 托管、嵌在对话旁的页面。应用由工作台构建，每个应用都在自己的会话里、用自己的工具运行。"
              )}
            </p>
          </EmptyHeader>
        </Empty>
      </Panel>
    )
  },
  "empty-no-results-named": function EmptyNoResultsNamed() {
    const t = useT()
    return (
      <Panel title={t("Chats", "对话")}>
        <SessionsSearch query="deploy" />
        <EmptyBlock
          icon={<SearchXIcon />}
          title={t("No chats match “deploy”", "没有对话匹配「deploy」")}
          action={
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Clear search", "清除搜索")}
            </Button>
          }
        />
      </Panel>
    )
  },
  "empty-no-data": function EmptyNoData() {
    const t = useT()
    return (
      <Panel title={t("Chats", "对话")}>
        <SessionsSearch query="deploy" />
        <EmptyBlock icon={<SearchXIcon />} title={t("No data", "暂无数据")} />
      </Panel>
    )
  },
  "empty-keeps-controls": function EmptyKeepsControls() {
    const t = useT()
    return (
      <Panel
        title={t("Chats", "对话")}
        action={
          <Button size="xs" variant="outline" tabIndex={-1}>
            <FilterIcon data-icon="inline-start" />
            {t("Archived", "已归档")}
          </Button>
        }
      >
        <EmptyBlock
          icon={<ArchiveIcon />}
          title={t("No archived chats", "没有已归档的对话")}
          action={
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Show all chats", "显示全部对话")}
            </Button>
          }
        />
      </Panel>
    )
  },
  "empty-replaces-page": function EmptyReplacesPage() {
    const t = useT()
    return (
      <Panel>
        <EmptyBlock
          className="py-10"
          icon={<ArchiveIcon />}
          title={t("No archived chats", "没有已归档的对话")}
          action={
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Show all chats", "显示全部对话")}
            </Button>
          }
        />
      </Panel>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Loading                                                                                       */
/* -------------------------------------------------------------------------------------------- */

function SkeletonRows({ n = 3 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex min-h-9 items-center gap-2.5 border-b px-3 py-2 last:border-b-0">
          <Skeleton className={cn("h-3", i % 2 ? "w-2/5" : "w-3/5")} />
          <Skeleton className="ml-auto h-3 w-10" />
        </div>
      ))}
    </>
  )
}

function SessionRows() {
  const d = useDemo()
  return (
    <>
      {listed.map((id) => (
        <Row key={id} end={<span className="text-muted-foreground shrink-0">{d.when(id)}</span>}>
          {d.title(id)}
        </Row>
      ))}
    </>
  )
}

function LongTask({ leave }: { leave?: boolean }) {
  const t = useT()
  return (
    <Panel title={t("Indexing the workspace", "正在为工作区建立索引")} bodyClassName="flex flex-col gap-3 p-3">
      <Progress value={41} className="w-full">
        <ProgressLabel className="text-xs font-normal">
          {leave ? t("About 4 minutes left", "大约还需 4 分钟") : t("1,240 of 3,000 files", "3,000 个文件中的 1,240 个")}
        </ProgressLabel>
        <ProgressValue className="text-xs" />
      </Progress>
      {leave ? (
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted-foreground break-keep">{t("You’ll get a notice when it’s done.", "完成后会通知你。")}</span>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Run in background", "在后台运行")}
          </Button>
        </span>
      ) : null}
    </Panel>
  )
}

function LoadingHero() {
  const t = useT()
  return (
    <StateHero
      label={t("How long the wait is", "等待时长")}
      states={[
        {
          id: "1s",
          label: t("Under 1 s", "1 秒内"),
          caption: t("Nothing: the content arrives before a spinner would register.", "什么都不显示：内容在 Spinner 出现前就到了。"),
          node: (
            <Panel title={t("Chats", "对话")}>
              <SessionRows />
            </Panel>
          ),
        },
        {
          id: "3s",
          label: t("1–3 s", "1–3 秒"),
          caption: t("A skeleton in the shape of what is coming.", "按即将出现的内容画出骨架屏。"),
          node: (
            <Panel title={t("Chats", "对话")}>
              <SkeletonRows />
            </Panel>
          ),
        },
        {
          id: "10s",
          label: t("3–10 s", "3–10 秒"),
          caption: t("Progress, and what is happening.", "显示进度，并说明在做什么。"),
          node: <LongTask />,
        },
        {
          id: "long",
          label: t("Over 10 s", "10 秒以上"),
          caption: t("Progress, and a way to leave.", "显示进度，并让人可以离开。"),
          node: <LongTask leave />,
        },
      ]}
    />
  )
}

function SettingsForm({ saving, blocked }: { saving?: boolean; blocked?: boolean }) {
  const t = useT()
  return (
    <Panel bodyClassName="flex flex-col gap-3 p-3">
      <Field>
        <FieldLabel>{t("Default model", "默认模型")}</FieldLabel>
        <Input defaultValue="claude-opus-5-5" tabIndex={-1} readOnly lang="en" />
      </Field>
      <span className="flex justify-end">
        <Button size="sm" disabled={saving} tabIndex={-1}>
          {saving ? <Spinner data-icon="inline-start" /> : null}
          {saving ? t("Saving…", "正在保存…") : t("Save", "保存")}
        </Button>
      </span>
      {blocked ? (
        <>
          <span className={cn(scrim, "rounded-xl")} />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className={cn(floating, "rounded-full p-2")}>
              <Spinner className="size-5" />
            </span>
          </span>
        </>
      ) : null}
    </Panel>
  )
}

const loadingArt: Record<string, () => React.ReactNode> = {
  "loading-skeleton": function LoadingSkeleton() {
    const t = useT()
    return (
      <Panel title={t("Chats", "对话")}>
        <SkeletonRows />
      </Panel>
    )
  },
  "loading-page-spinner": function LoadingPageSpinner() {
    const t = useT()
    return (
      <Panel title={t("Chats", "对话")} bodyClassName="flex h-16 items-center justify-center">
        <Spinner className="text-muted-foreground size-5" />
      </Panel>
    )
  },
  "loading-button": () => <SettingsForm saving />,
  "loading-blocking": () => <SettingsForm saving blocked />,
  "loading-progress": () => <LongTask />,
  "loading-please-wait": function LoadingPleaseWait() {
    const t = useT()
    return (
      <Panel title={t("Indexing the workspace", "正在为工作区建立索引")} bodyClassName="flex items-center gap-2 p-3">
        <Spinner className="text-muted-foreground" />
        <span className="text-muted-foreground">{t("Please wait…", "请稍候…")}</span>
      </Panel>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Degraded service                                                                              */
/* -------------------------------------------------------------------------------------------- */

/** The person's message, the kit's user bubble, with a line under it: queued, or not sent. */
function Sent({ children, note }: { children?: React.ReactNode; note?: React.ReactNode }) {
  return (
    <Message align="end">
      <MessageContent className="items-end gap-1">
        <KitBubble variant="muted" align="end">
          <BubbleContent>{children}</BubbleContent>
        </KitBubble>
        {note}
      </MessageContent>
    </Message>
  )
}

function OfflineSession({
  banner = true,
  lost,
  delivered,
}: {
  banner?: boolean
  lost?: boolean
  /** Back online: the queued message has gone out on its own and the agent has answered it. */
  delivered?: boolean
}) {
  const t = useT()
  return (
    <Panel>
      {banner ? (
        <AlertBanner variant="warning">
          <WifiOffIcon />
          <AlertDescription className="break-keep">
            {t("You’re offline. Messages you send now are queued and sent when you reconnect.", "你已离线。现在发送的消息会先排队，重新连接后再发出。")}
          </AlertDescription>
        </AlertBanner>
      ) : null}
      <div className="flex flex-col gap-3 p-3">
        <span className="text-sm text-pretty">{t(`All ${tokenRefresh.tests} tests pass. I pushed the branch.`, `${tokenRefresh.tests} 个测试全部通过，分支已推送。`)}</span>
        {lost ? (
          // No banner and no queue: the failure itself is the whole story.
          <Sent
            note={
              <Status status="error" className="text-xs">
                {t("Not sent", "未发送")}
              </Status>
            }
          >
            {t("Open a pull request for it", "为它开一个 PR")}
          </Sent>
        ) : delivered ? (
          <>
            <Sent>{t("Open a pull request for it", "为它开一个 PR")}</Sent>
            <span className="text-sm text-pretty">{t(`Opened #${tokenRefresh.pr}.`, `已开 #${tokenRefresh.pr}。`)}</span>
          </>
        ) : (
          <Sent
            note={
              <span className="text-muted-foreground flex items-center gap-1 text-xs">
                <ClockIcon aria-hidden="true" className="size-3" />
                {t("Sends when you reconnect", "重新连接后发送")}
              </span>
            }
          >
            {t("Open a pull request for it", "为它开一个 PR")}
          </Sent>
        )}
      </div>
    </Panel>
  )
}

function ProviderSessions({ banner }: { banner: "named" | "vague" | "none" }) {
  const t = useT()
  const d = useDemo()
  // The model's name with no-break spaces, so it never splits across lines.
  const model = models.opus.name.replaceAll(" ", "\u00a0")
  // demo-data's running sessions: the two on Opus pause, the one on Sonnet goes on.
  const rows = (["uploadTest", "bumpVite", "migrate"] as const).map((id) => ({
    name: d.title(id),
    model: models[sessions[id].model].name,
    paused: sessions[id].model === "opus",
  }))
  return (
    <Panel>
      {banner === "named" ? (
        <AlertBanner variant="warning">
          <TriangleAlertIcon />
          <AlertDescription className="break-keep">{t(`${models.opus.provider} isn’t serving ${model}. Chats that use it are paused.`, `${models.opus.provider} 暂时无法提供 ${model}，使用它的对话已暂停。`)}</AlertDescription>
        </AlertBanner>
      ) : banner === "vague" ? (
        <AlertBanner variant="warning">
          <TriangleAlertIcon />
          <AlertDescription className="break-keep">{t("Network error. Please try again later.", "网络错误，请稍后再试。")}</AlertDescription>
        </AlertBanner>
      ) : null}
      {rows.map((r) => (
        <Row
          key={r.name}
          end={
            r.paused ? (
              // Paused, not stopped: the pause mark Cost uses, in the warning tone of a state that
              // waits on something.
              <Status status="pending">
                <CirclePauseIcon aria-hidden="true" className="pk-status-icon pk-status-tone-pending shrink-0" />
                {t("Paused", "已暂停")}
              </Status>
            ) : (
              <Status status="running" />
            )
          }
        >
          {/* The title is what people look for and the model is what the banner names: each has
              its own line, so neither is cut for the other. */}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate">{r.name}</span>
            <span className="text-muted-foreground truncate">{r.model}</span>
          </span>
        </Row>
      ))}
    </Panel>
  )
}

function MachinesPartial() {
  const t = useT()
  const d = useDemo()
  const box = machines.buildBox.name
  return (
    <Panel title={t("Machines", "机器")}>
      <Row end={<span className="text-muted-foreground tabular-nums">{t(`${machines.local.sessions} chats`, `${machines.local.sessions} 个对话`)}</span>}>
        <span className="flex items-center gap-2">
          <ServerIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
          {machineName(machines.local, d.lang)}
        </span>
      </Row>
      <div className="flex flex-col gap-2 border-b px-3 py-2">
        <span className="flex items-center gap-2">
          <ServerIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
          {box}
        </span>
        <Alert variant="destructive" className="py-2">
          <OctagonXIcon />
          <AlertTitle className="font-normal break-keep">
            {/* The machine name never splits at its hyphens. */}
            {d.lang === "zh" ? (
              <>
                无法加载 <span className="whitespace-nowrap">{box}</span> 上的对话。
              </>
            ) : (
              <>
                Couldn’t load the chats on <span className="whitespace-nowrap">{box}</span>.
              </>
            )}
          </AlertTitle>
          <AlertAction>
            <Button size="xs" variant="outline" tabIndex={-1}>
              <RefreshCwIcon data-icon="inline-start" />
              {t("Retry", "重试")}
            </Button>
          </AlertAction>
        </Alert>
      </div>
      <Row end={<Status status="stopped" className="text-muted-foreground shrink-0">{t("Offline", "离线")}</Status>}>
        <span className="flex items-center gap-2">
          <ServerIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
          {machines.gpuRunner.name}
        </span>
      </Row>
    </Panel>
  )
}

function DegradedHero() {
  const t = useT()
  return (
    <StateHero
      label={t("What failed", "出错的部分")}
      states={[
        {
          id: "offline",
          label: t("Offline", "离线"),
          caption: t("A banner until the connection is back; the message waits.", "横幅一直留到网络恢复；消息先排队。"),
          node: <OfflineSession />,
        },
        {
          id: "provider",
          label: t("Provider down", "Provider 无响应"),
          caption: t("Only the chats that use it pause.", "只有用到它的对话暂停。"),
          node: <ProviderSessions banner="named" />,
        },
        {
          id: "partial",
          label: t("Part failed", "部分失败"),
          caption: t("The part that failed says so in its place, with Retry.", "出错的部分就地说明，并提供「重试」。"),
          node: <MachinesPartial />,
        },
      ]}
    />
  )
}

const degradedArt: Record<string, () => React.ReactNode> = {
  "degraded-partial": () => <MachinesPartial />,
  "degraded-whole-page": function DegradedWholePage() {
    const t = useT()
    return (
      <Panel title={t("Machines", "机器")}>
        <EmptyBlock
          icon={<TriangleAlertIcon />}
          title={t("Something went wrong", "出错了")}
          action={
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Reload", "重新加载")}
            </Button>
          }
        />
      </Panel>
    )
  },
  "degraded-queued": () => <OfflineSession banner={false} delivered />,
  "degraded-lost": () => <OfflineSession banner={false} lost />,
  "degraded-cause": () => <ProviderSessions banner="named" />,
  "degraded-vague": () => <ProviderSessions banner="vague" />,
}

/* -------------------------------------------------------------------------------------------- */
/* Disabled and read-only                                                                        */
/* -------------------------------------------------------------------------------------------- */

function ModelRow({ reason = true }: { reason?: boolean }) {
  const t = useT()
  return (
    <Field>
      <FieldLabel>{t("Model", "模型")}</FieldLabel>
      <Button variant="outline" disabled tabIndex={-1} className="justify-between font-normal">
        Claude Opus 5.5
        <ChevronDownIcon data-icon="inline-end" />
      </Button>
      {reason ? <FieldDescription className="break-keep">{t("Stop the run to change the model.", "停止运行后才能更换模型。")}</FieldDescription> : null}
    </Field>
  )
}

function ReadOnlyValue({ label, value, middle, after }: { label: string; value: string; middle?: boolean; after?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <span className="flex min-w-0 items-center gap-1">
        <Truncate position={middle ? "middle" : "end"} className="font-mono text-xs select-text" lang="en">
          {value}
        </Truncate>
        <CopyButton value={value} size="icon-xs" tabIndex={-1} />
        {after}
      </span>
    </div>
  )
}

function DisabledHero() {
  const t = useT()
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 flex flex-col gap-4 rounded-xl p-4 ring-1">
        <span className="flex items-center justify-between gap-2">
          <span className="font-heading text-base font-medium">{t("Chat", "对话")}</span>
          <Status status="running" />
        </span>
        <Field>
          <FieldLabel>{t("Model", "模型")}</FieldLabel>
          <Pinned n={1} depth={1}>
            <Button variant="outline" disabled tabIndex={-1} className="w-full justify-between font-normal">
              Claude Opus 5.5
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </Pinned>
          <Pinned n={2} depth={1}>
            <FieldDescription className="break-keep">{t("Stop the run to change the model.", "停止运行后才能更换模型。")}</FieldDescription>
          </Pinned>
        </Field>
        <Pinned n={3} depth={1} at="top">
          <ReadOnlyValue label={t("Workspace", "工作区")} value="~/Developer/penguin-harness/packages/kit" middle />
        </Pinned>
        <ReadOnlyValue label={t("Session ID", "会话 ID")} value="sess_01HZX8M4Q2K9WZ7RTV3B6N" middle after={<Pin n={4} className="static ml-1" />} />
      </div>
    </PinFrame>
  )
}

const disabledArt: Record<string, () => React.ReactNode> = {
  "disabled-reason": () => (
    <Panel bodyClassName="p-3">
      <ModelRow />
    </Panel>
  ),
  // What a grey control with no reason leads to: the person has to stop and ask.
  "disabled-no-reason": function DisabledNoReason() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3 text-sm">
        <Panel bodyClassName="p-3">
          <ModelRow reason={false} />
        </Panel>
        <UserSays>{t("Why can’t I change the model?", "为什么换不了模型？")}</UserSays>
      </div>
    )
  },
  "readonly-text": function ReadonlyText() {
    const t = useT()
    return (
      <Panel bodyClassName="p-3">
        <ReadOnlyValue label={t("Session ID", "会话 ID")} value="sess_01HZX8M4Q2K9WZ7RTV3B6N" />
      </Panel>
    )
  },
  "readonly-dimmed": function ReadonlyDimmed() {
    const t = useT()
    return (
      <Panel bodyClassName="p-3">
        <Field data-disabled>
          <FieldLabel>{t("Session ID", "会话 ID")}</FieldLabel>
          <Input disabled defaultValue="sess_01HZX8M4Q2K9WZ7RTV3B6N" tabIndex={-1} lang="en" className="font-mono text-xs" />
        </Field>
      </Panel>
    )
  },
  "disabled-hidden": function DisabledHidden() {
    const t = useT()
    return (
      <div className="flex w-full justify-center">
        <StaticMenu items={[{ label: t("Rename", "重命名") }, { label: t("Duplicate", "创建副本") }, { label: t("Archive", "归档") }]} />
      </div>
    )
  },
  "disabled-all-shown": function DisabledAllShown() {
    const t = useT()
    return (
      <div className="flex w-full justify-center">
        <StaticMenu
          items={[
            { label: t("Rename", "重命名") },
            { label: t("Duplicate", "创建副本") },
            { label: t("Archive", "归档") },
            { label: t("Transfer to another team", "转移到其他团队"), disabled: true },
            { label: t("Change billing owner", "更换账单负责人"), disabled: true },
            { label: t("Delete the workspace", "删除工作区"), disabled: true },
          ]}
        />
      </div>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Destructive actions                                                                           */
/* -------------------------------------------------------------------------------------------- */

function ListBehind({ minus, tall }: { minus?: boolean; tall?: boolean }) {
  const t = useT()
  const d = useDemo()
  return (
    <Panel title={t("Chats", "对话")} className={tall ? "min-h-72" : "min-h-52"}>
      {(minus ? finished.slice(1) : finished).map((id) => (
        <Row key={id}>{d.title(id)}</Row>
      ))}
    </Panel>
  )
}

function UndoScene() {
  const t = useT()
  const d = useDemo()
  return (
    <div className="relative w-full">
      <ListBehind minus />
      <StaticToast className="absolute right-2 bottom-2 left-8" title={t(`Archived “${d.title(finished[0])}”`, `已归档「${d.title(finished[0])}」`)} action={t("Undo", "撤销")} />
    </div>
  )
}

function DeleteSessionScene({ vague }: { vague?: boolean }) {
  const t = useT()
  const d = useDemo()
  const h = sessions[finished[0]].history!
  return (
    <ModalOver
      onRow
      over={
        vague ? (
          <AlertCard title={t("Are you sure?", "确定吗？")}>
            <span className="flex justify-end gap-1.5">
              <Button size="xs" variant="outline" tabIndex={-1}>
                {t("No", "否")}
              </Button>
              <Button size="xs" tabIndex={-1}>
                {t("Yes", "是")}
              </Button>
            </span>
          </AlertCard>
        ) : (
          <AlertCard
            title={t(`Delete “${d.title(finished[0])}”?`, `删除「${d.title(finished[0])}」？`)}
            body={t(`Its ${h.messages} messages and ${h.checkpoints} checkpoints will be deleted. This can’t be undone.`, `它的 ${h.messages} 条消息和 ${h.checkpoints} 个检查点都会被删除，无法恢复。`)}
          >
            <span className="flex flex-wrap justify-end gap-1.5">
              <Button size="xs" variant="outline" tabIndex={-1}>
                {t("Cancel", "取消")}
              </Button>
              <Button size="xs" variant="destructive" tabIndex={-1}>
                {t("Delete chat", "删除对话")}
              </Button>
            </span>
          </AlertCard>
        )
      }
    >
      <ListBehind />
    </ModalOver>
  )
}

function TypeToConfirm({ small }: { small?: boolean }) {
  const t = useT()
  // The docs project, with demo-data's sessions in it.
  const name = small ? t("Untitled draft", "未命名草稿") : projects[2]
  const count = sessionList.filter((s) => s.project === projects[2]).length
  return (
    <ModalOver
      onRow
      over={
        <AlertCard
          title={small ? t("Delete the draft?", "删除这份草稿？") : t(`Delete the project “${name}”?`, `删除项目「${name}」？`)}
          body={
            small
              ? undefined
              : t(`Its ${count} chats, their messages and every checkpoint will be deleted.`, `其中的 ${count} 个对话、它们的消息和所有检查点都会被删除。`)
          }
        >
          <Field className="gap-1.5">
            <FieldLabel className="text-xs font-normal">
              {t("Type", "输入")} <code className="font-mono">{name}</code> {t("to confirm", "以确认")}
            </FieldLabel>
            <Input defaultValue={name} tabIndex={-1} readOnly className="h-7 text-xs" />
          </Field>
          <span className="flex flex-wrap justify-end gap-1.5">
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
            <Button size="xs" variant="destructive" tabIndex={-1}>
              {small ? t("Delete draft", "删除草稿") : t("Delete project", "删除项目")}
            </Button>
          </span>
        </AlertCard>
      }
    >
      <ListBehind tall />
    </ModalOver>
  )
}

function DestructiveHero() {
  const t = useT()
  return (
    <StateHero
      label={t("Can it be undone", "能否撤销")}
      states={[
        { id: "undo", label: t("Undoable", "可撤销"), caption: t("Do it at once, and offer Undo.", "立即执行，并提供「撤销」。"), node: <UndoScene /> },
        { id: "confirm", label: t("Final", "不可撤销"), caption: t("Ask once, and say what will be lost.", "先确认一次，说明会失去什么。"), node: <DeleteSessionScene /> },
        { id: "type", label: t("Loses a lot", "影响很大"), caption: t("Ask for the name when much is lost at once.", "一次失去很多时，要求输入名称。"), node: <TypeToConfirm /> },
      ]}
    />
  )
}

const destructiveArt: Record<string, () => React.ReactNode> = {
  "destructive-undo": () => <UndoScene />,
  "destructive-confirm-archive": function DestructiveConfirmArchive() {
    const t = useT()
    const d = useDemo()
    return (
      <ModalOver
        onRow
        over={
          <AlertCard title={t(`Archive “${d.title(finished[0])}”?`, `归档「${d.title(finished[0])}」？`)} body={t("You can find it under Archived.", "可以在「已归档」中找到它。")}>
            <span className="flex flex-wrap justify-end gap-1.5">
              <Button size="xs" variant="outline" tabIndex={-1}>
                {t("Cancel", "取消")}
              </Button>
              <Button size="xs" tabIndex={-1}>
                {t("Archive", "归档")}
              </Button>
            </span>
          </AlertCard>
        }
      >
        <ListBehind />
      </ModalOver>
    )
  },
  "destructive-named": () => <DeleteSessionScene />,
  "destructive-vague": () => <DeleteSessionScene vague />,
  "destructive-type": () => <TypeToConfirm />,
  "destructive-type-small": () => <TypeToConfirm small />,
}

/* -------------------------------------------------------------------------------------------- */
/* Status                                                                                        */
/* -------------------------------------------------------------------------------------------- */

type Run = { name: string; status: "running" | "pending" | "error" | "success"; word: string }

/** One demo-data session in each state: running, waiting, failed, done. */
const runIds = ["migrate", "fixFlaky", "bumpBaseUi", "releaseNotes"] as const

function useRuns(): Run[] {
  const d = useDemo()
  return runIds.map((id) => ({ name: d.title(id), status: d.status(id), word: d.word(id) }))
}

function useDotStates() {
  return useRuns().slice(0, 3)
}

const toneText: Record<Run["status"], string> = {
  running: "text-info",
  pending: "text-warning-mark",
  error: "text-destructive",
  success: "text-success",
}
const toneBadge: Record<Run["status"], "info" | "warning" | "destructive" | "success"> = {
  running: "info",
  pending: "warning",
  error: "destructive",
  success: "success",
}

function StatusHero() {
  const t = useT()
  const runs = useRuns()
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 rounded-xl text-xs ring-1">
        <div className="relative flex min-h-10 items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-sm font-medium">{t("Chats", "对话")}</span>
          <Status status="pending" className="shrink-0">{t("1 waiting for approval", "1 项待审批")}</Status>
          <Pin n={1} className="top-1/2 -left-8 -translate-y-1/2" />
        </div>
        {runs.map((r, i) => (
          // As Row with `wrap`: the status goes under the title when the row can't hold both.
          <div key={r.name} className="relative flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 truncate">{r.name}</span>
            <Status status={r.status} className="shrink-0">
              {r.word}
            </Status>
            {i < 3 ? <Pin n={i + 2} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
          </div>
        ))}
      </div>
    </PinFrame>
  )
}

const statusArt: Record<string, () => React.ReactNode> = {
  "status-icon-word": function StatusIconWord() {
    const t = useT()
    const dots = useDotStates()
    return (
      <Panel title={t("Chats", "对话")}>
        {dots.map((m) => (
          <Row key={m.name} wrap end={<Status status={m.status} className="shrink-0">{m.word}</Status>}>
            {m.name}
          </Row>
        ))}
      </Panel>
    )
  },
  "status-dot-only": function StatusDotOnly() {
    const t = useT()
    const dots = useDotStates()
    const dot = { running: "bg-muted-foreground", pending: "bg-warning", error: "bg-destructive", success: "bg-success" } as const
    return (
      <Panel title={t("Chats", "对话")}>
        {dots.map((m) => (
          <Row key={m.name} end={<span className={cn("size-2 shrink-0 rounded-full", dot[m.status])} />}>
            {m.name}
          </Row>
        ))}
      </Panel>
    )
  },
  "status-calm": function StatusCalm() {
    const t = useT()
    const runs = useRuns()
    return (
      <Panel title={t("Chats", "对话")}>
        {runs.map((r) => (
          <Row key={r.name} wrap end={<Status status={r.status} className="shrink-0">{r.word}</Status>}>
            {r.name}
          </Row>
        ))}
      </Panel>
    )
  },
  "status-loud": function StatusLoud() {
    const t = useT()
    const runs = useRuns()
    return (
      <Panel title={t("Chats", "对话")}>
        {runs.map((r) => (
          <Row key={r.name} wrap end={<Badge variant={toneBadge[r.status]}>{r.word}</Badge>}>
            <span className={cn("font-medium", toneText[r.status])}>{r.name}</span>
          </Row>
        ))}
      </Panel>
    )
  },
  "status-rollup": function StatusRollup() {
    const t = useT()
    return (
      <Panel>
        <Row end={<Status status="pending" className="shrink-0">{t("1 waiting for approval", "1 项待审批")}</Status>}>
          <span className="flex items-center gap-1.5 font-medium">
            <ChevronDownIcon aria-hidden="true" className="text-muted-foreground size-3 -rotate-90" />
            penguin-harness
          </span>
        </Row>
      </Panel>
    )
  },
  "status-rollup-hidden": function StatusRollupHidden() {
    const t = useT()
    return (
      <Panel>
        <Row end={<Status status="running" className="shrink-0">{t("Running", "运行中")}</Status>}>
          <span className="flex items-center gap-1.5 font-medium">
            <ChevronDownIcon aria-hidden="true" className="text-muted-foreground size-3 -rotate-90" />
            penguin-harness
          </span>
        </Row>
      </Panel>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Search and filter                                                                             */
/* -------------------------------------------------------------------------------------------- */

function Mark({ children }: { children?: React.ReactNode }) {
  return <mark className="bg-foreground/10 text-foreground rounded-[3px] px-px font-medium">{children}</mark>
}

function Chip({ children }: { children?: React.ReactNode }) {
  const t = useT()
  return (
    <Badge variant="secondary" className="gap-1 pr-1">
      {children}
      <span className="hover:bg-foreground/10 flex size-3.5 items-center justify-center rounded-full" aria-label={t("Remove", "移除")}>
        <XIcon className="size-2.5" />
      </span>
    </Badge>
  )
}

/** `hidden` adds a row that matched on a field the list doesn't show: "why" shows that field under
 *  it with the match marked, "bare" shows only the title. */
/** The search: "flaky" in English, 不稳定 in Chinese, which demo-data's titles match twice. */
const useQuery = () => (useDemo().lang === "zh" ? "不稳定" : "flaky")

/** `text` with the first match of `query` marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase())
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <Mark>{text.slice(at, at + query.length)}</Mark>
      {text.slice(at + query.length)}
    </>
  )
}

/** The sessions whose title matches, and (`hidden`) bumpVite, which matches only in its summary. */
const matchIds = ["uploadTest", "fixFlaky"] as const

function Results({ hidden }: { hidden?: "why" | "bare" }) {
  const t = useT()
  const d = useDemo()
  const q = useQuery()
  const machine = (id: SessionId) => machineName(machines[sessions[id].machine], d.lang)
  const summary = sessions.bumpVite.summary![d.lang]
  const at = summary.toLowerCase().indexOf(q.toLowerCase())
  // The excerpt is windowed around the match, so the mark is on the line however narrow the row:
  // at most 6 CJK or 12 Latin characters before it, starting after a space when one falls inside.
  const reach = at - (d.lang === "zh" ? 6 : 12)
  const space = summary.indexOf(" ", reach)
  const from = reach <= 0 ? 0 : space >= 0 && space < at ? space + 1 : reach
  return (
    <div>
      {matchIds.map((id) => (
        <Row key={id} end={<span className="text-muted-foreground shrink-0">{machine(id)}</span>}>
          <Marked text={d.title(id)} query={q} />
        </Row>
      ))}
      {hidden ? (
        <div className="flex min-h-9 items-center justify-between gap-3 px-3 py-2">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate">{d.title("bumpVite")}</span>
            {hidden === "why" ? (
              <span className="text-muted-foreground truncate text-xs">
                {t("summary: ", "摘要：")}
                {from > 0 ? "…" : null}
                <Marked text={summary.slice(from)} query={q} />
              </span>
            ) : null}
          </span>
          <span className="text-muted-foreground shrink-0">{machine("bumpVite")}</span>
        </div>
      ) : null}
    </div>
  )
}

function FilterBar({
  query,
  chips = true,
  count = true,
  found = matchIds.length,
  pins = false,
}: {
  query?: string
  chips?: boolean
  count?: boolean
  found?: number
  pins?: boolean
}) {
  const t = useT()
  const q = useQuery()
  return (
    <div className="flex flex-col gap-2 border-b p-2.5">
      <div className="relative">
        <SearchInput defaultValue={query ?? q} aria-label={t("Search chats", "搜索对话")} tabIndex={-1} readOnly className="h-7 text-xs" />
        {pins ? <Pin n={1} className="top-1/2 -left-10.5 -translate-y-1/2" /> : null}
      </div>
      {chips ? (
        <div className="relative flex flex-wrap items-center gap-1.5">
          <Chip>{t(`Project: ${projects[0]}`, `项目：${projects[0]}`)}</Chip>
          <Chip>{t(`Machine: ${machineName(machines.local, "en")}`, `机器：${machineName(machines.local, "zh")}`)}</Chip>
          {pins ? <Pin n={2} className="top-1/2 -left-10.5 -translate-y-1/2" /> : null}
        </div>
      ) : null}
      {count ? (
        <span className="text-muted-foreground relative flex items-center justify-between gap-2 text-xs">
          {t(`${found} of ${sessionList.length} chats`, `${sessionList.length} 个对话中的 ${found} 个`)}
          {chips ? (
            <Button size="xs" variant="ghost" tabIndex={-1} className="h-5 px-1.5">
              {t("Clear all", "全部清除")}
            </Button>
          ) : null}
          {pins ? <Pin n={3} className="top-1/2 -left-10.5 -translate-y-1/2" /> : null}
        </span>
      ) : null}
    </div>
  )
}

function SearchHero() {
  const t = useT()
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 relative rounded-xl text-xs ring-1">
        <FilterBar pins />
        <div className="relative">
          <Results />
          <Pin n={4} className="top-4 -left-8" />
        </div>
      </div>
      {/* The pins stand outside the card, so they are not clipped by it. */}
      <span className="sr-only">{t("Chats filtered by “flaky”", "按「不稳定」筛选的对话")}</span>
    </PinFrame>
  )
}

const searchArt: Record<string, () => React.ReactNode> = {
  "search-chips": function SearchChips() {
    return (
      <Panel>
        <FilterBar />
        <Results />
      </Panel>
    )
  },
  "search-hidden-filters": function SearchHiddenFilters() {
    const t = useT()
    const q = useQuery()
    return (
      <Panel>
        <div className="flex flex-col gap-2 border-b p-2.5">
          <div className="flex items-center gap-2">
            <SearchInput defaultValue={q} aria-label={t("Search chats", "搜索对话")} tabIndex={-1} readOnly className="h-7 flex-1 text-xs" />
            <Button size="xs" variant="outline" tabIndex={-1} className="relative">
              <FilterIcon data-icon="inline-start" />
              {t("Filter", "筛选")}
              <span className="bg-foreground absolute -top-1 -right-1 size-2 rounded-full" />
            </Button>
          </div>
          <span className="text-muted-foreground text-xs">{t(`${matchIds.length} of ${sessionList.length} chats`, `${sessionList.length} 个对话中的 ${matchIds.length} 个`)}</span>
        </div>
        <Results />
      </Panel>
    )
  },
  "search-no-results-named": function SearchNoResultsNamed() {
    const t = useT()
    return (
      <Panel>
        <FilterBar query="deploy" count={false} />
        <EmptyBlock
          className="py-4"
          icon={<SearchXIcon />}
          title={t("No chats match “deploy” with these filters", "在当前筛选条件下，没有对话匹配「deploy」")}
          action={
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Clear filters", "清除筛选")}
            </Button>
          }
        />
      </Panel>
    )
  },
  "search-no-results-bare": function SearchNoResultsBare() {
    const t = useT()
    return (
      <Panel>
        <FilterBar query="deploy" count={false} />
        <p className="text-muted-foreground p-6 text-center">{t("No results", "无结果")}</p>
      </Panel>
    )
  },
  "search-highlight": () => (
    <Panel>
      <FilterBar chips={false} found={matchIds.length + 1} />
      <Results hidden="why" />
    </Panel>
  ),
  "search-no-highlight": () => (
    <Panel>
      <FilterBar chips={false} found={matchIds.length + 1} />
      <Results hidden="bare" />
    </Panel>
  ),
}

/* -------------------------------------------------------------------------------------------- */
/* Keyboard shortcuts                                                                            */
/* -------------------------------------------------------------------------------------------- */

function KeyboardHero() {
  const t = useT()
  return (
    <PinFrame className="max-w-lg">
      <div className="flex flex-col gap-6 @sm/art:flex-row @sm/art:items-start @sm/art:justify-between">
        <Pinned n={1} at="top">
          <StaticMenu
            items={[
              { label: t("New chat", "新建对话"), keys: ["⌥", "⌘", "N"] },
              { label: t("Search", "搜索"), keys: ["⌥", "⌘", "S"] },
              { label: t("Archive", "归档") },
              { label: t("Rename", "重命名") },
            ]}
          />
        </Pinned>
        <div className="flex flex-col items-start gap-6">
          <Pinned n={2} at="top" className="flex flex-col items-start gap-1.5">
            <Button size="icon-sm" variant="outline" tabIndex={-1} aria-label={t("Toggle sidebar", "切换侧边栏")}>
              <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
            </Button>
            <StaticTooltip>
              {t("Toggle sidebar", "切换侧边栏")}
              <KbdGroup>
                <Kbd>⌘</Kbd>
                <Kbd>B</Kbd>
              </KbdGroup>
            </StaticTooltip>
          </Pinned>
          <Pinned n={3}>
            <Button size="sm" variant="secondary" tabIndex={-1} className="rounded-full px-3">
              {t("1 waiting for approval", "1 项待审批")}
              <Kbd aria-hidden="true">J</Kbd>
            </Button>
          </Pinned>
          <Pinned n={4}>
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
              {t("All shortcuts", "全部快捷键")}
              <Kbd>?</Kbd>
            </span>
          </Pinned>
        </div>
      </div>
    </PinFrame>
  )
}

/** A run and its terminal after the person pressed Ctrl+C there. `stopKeys` is the agent's stop
 *  key: Esc leaves Ctrl+C to the terminal (the dev server exits, the run goes on); Ctrl+C takes it
 *  (the run stops, the dev server keeps going). */
function TerminalDock({ stopKeys }: { stopKeys: string[] }) {
  const t = useT()
  const d = useDemo()
  const stole = stopKeys.includes("C")
  return (
    <div className="flex w-full flex-col gap-2">
      <Panel>
        <Row
          end={
            <span className="flex shrink-0 items-center gap-2">
              <Status status={stole ? "stopped" : "running"} className="text-xs" />
              <KbdGroup aria-label={t("Stop the run", "停止运行")}>
                {stopKeys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </KbdGroup>
            </span>
          }
        >
          {d.title("uploadTest")}
        </Row>
      </Panel>
      <LogView className="text-xs" lang="en">
        <LogViewHeader>
          <LogViewTitle>{t("Terminal", "终端")}</LogViewTitle>
        </LogViewHeader>
        <LogViewContent
          lines={
            stole
              ? ["$ pnpm dev", "  ready on http://localhost:5173", "  page reload src/App.tsx"]
              : ["$ pnpm dev", "  ready on http://localhost:5173", "^C", "$"]
          }
          aria-label={t("Terminal", "终端")}
        />
      </LogView>
    </div>
  )
}

const keyboardArt: Record<string, () => React.ReactNode> = {
  "keys-esc": () => <TerminalDock stopKeys={["Esc"]} />,
  "keys-ctrl-c": () => <TerminalDock stopKeys={["Ctrl", "C"]} />,
}

/* -------------------------------------------------------------------------------------------- */
/* Onboarding                                                                                    */
/* -------------------------------------------------------------------------------------------- */

/** The kit's PromptInput, as every Agent page draws it, with a Plan mode chip that may still be new. */
function Composer({ plan = true, badge = true }: { plan?: boolean; badge?: boolean }) {
  const t = useT()
  return (
    <AgentComposer
      tools={
        <>
          <PromptInputButton tabIndex={-1} aria-label={t("Add files", "添加文件")}>
            <PlusIcon />
          </PromptInputButton>
          {plan ? (
            <PromptInputButton tabIndex={-1}>
              {t("Plan mode", "计划模式")}
              {badge ? <NewBadge /> : null}
            </PromptInputButton>
          ) : null}
        </>
      }
    />
  )
}

function NewBadge() {
  const t = useT()
  return (
    <Badge variant="info" className="h-4 px-1.5 text-[10px]">
      {t("New", "新")}
    </Badge>
  )
}

function PlanTip({ className }: { className?: string }) {
  const t = useT()
  return (
    // Offset under the Plan mode chip and capped to what is left of the card, so its right edge
    // never passes the card's padding.
    <div className={cn(floating, "relative ml-8 flex w-60 max-w-[calc(100%-2rem)] flex-col gap-2 rounded-lg p-3 text-xs", className)}>
      <span aria-hidden="true" className="bg-popover dark:bg-(--flyout) ring-foreground/10 absolute -top-1 left-10 size-2 rotate-45 [clip-path:polygon(0_0,100%_0,0_100%)] ring-1" />
      <span className="text-pretty">
        {t("In plan mode the agent proposes a plan before it edits files.", "在计划模式下，Agent 会先提出计划，再修改文件。")}
      </span>
      <span className="flex items-center justify-between gap-2">
        <span className="text-foreground underline underline-offset-4">{t("Learn more", "了解更多")}</span>
        <Button size="xs" tabIndex={-1}>
          {t("Got it", "知道了")}
        </Button>
      </span>
    </div>
  )
}

function Starters() {
  const t = useT()
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      {[t("Explain this repo", "讲解这个仓库"), t("Fix a failing test", "修复失败的测试"), t("Write release notes", "撰写发布说明")].map((s) => (
        <Button key={s} size="xs" variant="outline" tabIndex={-1} className="rounded-full">
          {s}
        </Button>
      ))}
    </div>
  )
}

function OnboardingHero() {
  const t = useT()
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 flex flex-col gap-4 rounded-xl p-4 ring-1">
        <Pinned n={1} depth={1} className="flex flex-col items-center gap-3 py-2 text-center">
          <FolderGitIcon aria-hidden="true" className="text-muted-foreground size-5" />
          <span className="text-sm font-medium">{t("What should the agent work on?", "要让 Agent 做什么？")}</span>
          <Starters />
        </Pinned>
        <div className="relative">
          <Composer />
          <Pin n={2} className="bottom-2.5 -left-12" />
        </div>
        <div className="relative -mt-2.5 w-full">
          <PlanTip />
          <Pin n={3} className="top-3 -left-12" />
          <Pin n={4} className="bottom-3.5 -left-12" />
        </div>
      </div>
    </PinFrame>
  )
}

const onboardingArt: Record<string, () => React.ReactNode> = {
  "onboard-tip": () => (
    <div className="flex w-full flex-col gap-1.5">
      <Composer />
      <PlanTip />
    </div>
  ),
  "onboard-tour": function OnboardTour() {
    const t = useT()
    return (
      <ModalOver
        over={
          <AlertCard title={t("Welcome to PenguinHarness!", "欢迎使用 PenguinHarness！")} body={t("Let’s take a quick tour of everything you can do.", "我们来快速看看你能做的所有事。")}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("1 of 8", "第 1 步，共 8 步")}</span>
              <Button size="xs" tabIndex={-1}>
                {t("Next", "下一步")}
              </Button>
            </span>
          </AlertCard>
        }
      >
        <div className="flex min-h-72 w-full flex-col justify-end">
          <Composer />
        </div>
      </ModalOver>
    )
  },
  "onboard-first-run": function OnboardFirstRun() {
    const t = useT()
    return (
      <div className="flex w-full flex-col items-center gap-3">
        <span className="text-sm font-medium">{t("What should the agent work on?", "要让 Agent 做什么？")}</span>
        <Starters />
        <Composer plan={false} />
      </div>
    )
  },
  "onboard-blank": () => (
    <div className="flex min-h-36 w-full flex-col justify-end">
      <Composer plan={false} />
    </div>
  ),
  "onboard-new-once": () => <ComposerChips all={false} />,
  "onboard-new-everywhere": () => <ComposerChips all />,
}

function ComposerChips({ all }: { all: boolean }) {
  const t = useT()
  // The three chips are the picture: they wrap in a narrow frame rather than scroll out of sight.
  return (
    <AgentComposer
      tools={
        <span className="flex min-w-0 flex-wrap gap-1">
          {[t("Plan mode", "计划模式"), t("Model", "模型"), t("Voice", "语音")].map((l, i) => (
            <PromptInputButton key={l} tabIndex={-1}>
              {l}
              {all || i === 0 ? <NewBadge /> : null}
            </PromptInputButton>
          ))}
        </span>
      }
    />
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Long content                                                                                  */
/* -------------------------------------------------------------------------------------------- */

/** The files demo-data's Windows-installer session changed: three long paths in one folder. */
const changed = sessions.windowsInstaller.files!

/**
 * The kit's Changes card, as every files list on the site draws it. The Do cuts each path with
 * ChangesPath (the kit's one path rule); the Don't keeps the same row and cuts the path at its end.
 */
function FileList({ middle }: { middle: boolean }) {
  const t = useT()
  return (
    <Changes className="w-full">
      <ChangesHeader>
        <FileDiffIcon />
        <ChangesTitle>{t(`${changed.length} files changed`, `改动了 ${changed.length} 个文件`)}</ChangesTitle>
      </ChangesHeader>
      <ChangesList>
        {changed.map(({ path: p, added, removed }) => (
          <ChangesItem key={p}>
            <ChangesItemIcon>
              <FilePenIcon />
            </ChangesItemIcon>
            {middle ? (
              <ChangesPath path={p} lang="en" />
            ) : (
              <span className="min-w-0 flex-1 truncate font-mono text-[0.8125rem]" lang="en">
                {p}
              </span>
            )}
            <ChangesStat additions={added} deletions={removed} />
          </ChangesItem>
        ))}
      </ChangesList>
    </Changes>
  )
}

// The token-refresh failure from demo-data, with the stack line that runs long.
const logLines = [
  ...tokenRefresh.failure.split("\n"),
  `    at scheduleRefresh (/home/runner/work/${tokenRefresh.project}/${tokenRefresh.project}/${tokenRefresh.files[0].path}:14:22)`,
]

/** The log in the kit's code well, unwrapped: it scrolls sideways inside its own box. On the
 *  card the dark code fill is the card's own, so the ring steps up to the hairline (CodeBlock does
 *  the same inside a Card). */
function Log({ className }: { className?: string }) {
  return (
    <CodeBlock size="sm" lang="en" className={cn("dark:ring-foreground/10", className)}>
      <CodeBlockContent className="scroll-fade-x overflow-hidden">{logLines.join("\n")}</CodeBlockContent>
    </CodeBlock>
  )
}

function LogWell({ widen }: { widen?: boolean }) {
  if (widen)
    return (
      <div className="w-full overflow-hidden">
        <div className="bg-card w-[85%] rounded-xl border p-3 text-xs">
          <Log className="w-max" />
        </div>
      </div>
    )
  return (
    <div className="bg-card w-full rounded-xl border p-3 text-xs">
      <Log />
    </div>
  )
}

/** Two of the files the same session changed, under its title and summary. */
const heroFiles = changed.slice(0, 2)

function LongHero() {
  const d = useDemo()
  // demo-data's longest title, and its summary: both run past the card in either language.
  const name = d.title("windowsInstaller")
  return (
    <PinFrame>
      <div className="bg-card ring-foreground/10 flex flex-col gap-3 rounded-xl p-4 text-xs ring-1">
        <div className="relative flex flex-col items-start gap-1.5">
          <Truncate className="max-w-full text-sm font-medium">
            {name}
          </Truncate>
          <StaticTooltip className="max-w-full whitespace-normal">{name}</StaticTooltip>
          <Pin n={1} className="top-0 -left-12" />
        </div>
        <div className="relative">
          <ClampedText lines={2}>
            <ClampedTextContent render={<p />} className="text-muted-foreground text-pretty">
              {sessions.windowsInstaller.summary![d.lang]}
            </ClampedTextContent>
            <ClampedTextTrigger tabIndex={-1} />
          </ClampedText>
          <Pin n={2} className="top-0 -left-12" />
        </div>
        <div className="relative flex flex-col">
          {/* The Changes row's path and counts (ChangesPath, ChangesStat), without the file icon: at 390 the
              hero card has room for '…/program-directory.nsh' only without it. The path takes the row's
              width up to the counts, and is cut only by it. */}
          {heroFiles.map(({ path: p, added, removed }) => (
            <span key={p} className="flex min-h-6 items-center gap-2">
              <ChangesPath path={p} lang="en" />
              <ChangesStat additions={added} deletions={removed} />
            </span>
          ))}
          <Pin n={3} className="top-0.5 -left-12" />
        </div>
        <div className="relative">
          <Log />
          <Pin n={4} className="top-2 -left-12" />
        </div>
      </div>
    </PinFrame>
  )
}

function KeyError({ cut }: { cut?: boolean }) {
  const t = useT()
  const text = t("This key was revoked. Create a new one in the OpenRouter console and paste it here.", "这个密钥已被吊销。请在 OpenRouter 控制台新建一个，再粘贴到这里。")
  return (
    <Panel bodyClassName="p-3">
      <Field>
        <FieldLabel>{t("API key", "API 密钥")}</FieldLabel>
        <Input aria-invalid defaultValue="sk-or-v1-8f2c" tabIndex={-1} readOnly lang="en" />
        <FieldError className={cut ? "truncate" : "text-pretty"}>{text}</FieldError>
      </Field>
    </Panel>
  )
}

const longArt: Record<string, () => React.ReactNode> = {
  "long-middle": () => <FileList middle />,
  "long-end": () => <FileList middle={false} />,
  "long-error-wraps": () => <KeyError />,
  "long-error-cut": () => <KeyError cut />,
  "long-log-frame": () => <LogWell />,
  "long-log-widens": () => <LogWell widen />,
}

/* -------------------------------------------------------------------------------------------- */
/* Thumbnails                                                                                    */
/* -------------------------------------------------------------------------------------------- */

const thumbField = "border-input h-3.5 rounded-[3px] border"

export const generalThumbs: Record<string, () => React.ReactNode> = {
  forms: () => (
    <ThumbCard className="gap-1.5">
      <Line className="w-1/4" />
      <span className={thumbField} />
      <Line className="w-1/3" />
      <span className="border-destructive h-3.5 rounded-[3px] border" />
      <span className="bg-destructive/60 block h-1.5 w-3/5 rounded-full" />
      <span className="mt-auto flex justify-end">
        <span className="bg-primary h-3.5 w-9 rounded-[3px]" />
      </span>
    </ThumbCard>
  ),
  "empty-states": () => (
    <ThumbCard className="items-center gap-1.5">
      <span className="bg-muted flex size-6 items-center justify-center rounded-md">
        <MessageSquarePlusIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
      </span>
      <Line className="w-1/3" />
      <span className="bg-primary mt-1 h-3.5 w-12 rounded-[3px]" />
    </ThumbCard>
  ),
  loading: () => (
    <ThumbCard className="gap-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-1.5">
          <span className="bg-muted size-2.5 rounded-full" />
          <span className={cn("bg-muted h-2 rounded-full", i % 2 ? "w-2/5" : "w-3/5")} />
        </span>
      ))}
      <span className="mt-auto flex flex-col gap-1">
        <Line className="w-1/3" />
        <span className="bg-muted h-1.5 w-full rounded-full">
          <span className="bg-primary block h-full w-2/5 rounded-full" />
        </span>
      </span>
    </ThumbCard>
  ),
  "degraded-service": () => (
    <ThumbCard flush>
      <span className="bg-muted flex h-4 items-center gap-1 border-b px-2">
        <WifiOffIcon aria-hidden="true" className="text-warning-mark size-2.5" />
        <Line className="w-1/2" />
      </span>
      <span className="flex flex-col gap-1.5 p-2.5">
        <Rows n={2} />
        <span className="flex items-center gap-1 rounded-[3px] border px-1.5 py-1">
          <TriangleAlertIcon aria-hidden="true" className="text-destructive size-2.5" />
          <Line className="w-2/5" />
          <span className="ml-auto h-2.5 w-6 rounded-[2px] border" />
        </span>
      </span>
    </ThumbCard>
  ),
  "disabled-and-read-only": () => (
    <ThumbCard className="gap-1.5">
      <Line className="w-1/4" />
      <span className={cn(thumbField, "opacity-50")} />
      <Line className="w-3/5" />
      <span className="mt-1">
        <Line className="w-1/4" />
      </span>
      <span className="flex items-center gap-1">
        <span className="bg-muted-foreground/40 block h-1.5 w-3/5 rounded-full" />
        <span className="size-2.5 rounded-[2px] border" />
      </span>
    </ThumbCard>
  ),
  "destructive-actions": () => (
    <ThumbCard flush className="gap-1.5">
      <span className="flex flex-col gap-1.5 p-2.5">
        <Rows n={4} />
      </span>
      <span className={scrim} />
      <span className={cn(dialogSurface, "absolute inset-x-[16%] top-[24%] flex flex-col gap-1.5 rounded-md p-2")}>
        <Line className="w-2/3" />
        <Line className="w-full" />
        <span className="mt-0.5 flex justify-end gap-1">
          <span className="h-2.5 w-5 rounded-sm border" />
          <span className="bg-destructive h-2.5 w-7 rounded-sm" />
        </span>
      </span>
    </ThumbCard>
  ),
  status: () => (
    <ThumbCard className="gap-1.5">
      {(["running", "pending", "error", "success"] as const).map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <Line className="w-2/5" />
          <span className="ml-auto flex items-center gap-1">
            <Status status={s} className="[&_[data-slot=status-label]]:hidden [&_svg]:size-2.5" />
            <span className="bg-muted-foreground/25 block h-1.5 w-6 rounded-full" />
          </span>
        </span>
      ))}
    </ThumbCard>
  ),
  "search-and-filter": () => (
    <ThumbCard className="gap-1.5">
      <span className="border-input flex h-4 items-center gap-1 rounded-[3px] border px-1.5">
        <SearchIcon aria-hidden="true" className="text-muted-foreground size-2.5" />
        <Line className="w-1/4" />
      </span>
      <span className="flex gap-1">
        <span className="bg-muted h-3 w-10 rounded-full" />
        <span className="bg-muted h-3 w-12 rounded-full" />
      </span>
      {[0, 1].map((i) => (
        <span key={i} className="flex items-center gap-1">
          <Line className="w-1/5" />
          <span className="bg-foreground/15 block h-1.5 w-5 rounded-full" />
          <Line className="w-1/4" />
        </span>
      ))}
    </ThumbCard>
  ),
  "keyboard-shortcuts": () => (
    <ThumbCard className="items-center gap-1.5">
      <span className={cn(floating, "flex w-28 flex-col gap-1.5 rounded-md p-1.5")}>
        {["⌥⌘N", "⌥⌘S", "Esc"].map((k) => (
          <span key={k} className="flex items-center justify-between">
            <Line className="w-1/2" />
            <span className="bg-muted text-muted-foreground rounded-[3px] px-1 font-mono text-[8px] leading-3">{k}</span>
          </span>
        ))}
      </span>
    </ThumbCard>
  ),
  onboarding: () => (
    <ThumbCard className="justify-end gap-1.5">
      <span className={cn(floating, "mb-1 flex w-24 flex-col gap-1 rounded-md p-1.5")}>
        <Line className="w-full" />
        <Line className="w-2/3" />
        <span className="bg-primary h-2.5 w-7 self-end rounded-[2px]" />
      </span>
      <span className="border-input flex h-6 items-center gap-1 rounded-lg border px-1.5">
        <span className="h-3 w-10 rounded-full border" />
        <span className="bg-info/60 h-2 w-3 rounded-full" />
      </span>
    </ThumbCard>
  ),
  "long-content": () => (
    <ThumbCard className="gap-1.5">
      {["packages/kit/…/tool.tsx", "packages/kit/…/confirmation.tsx", "packages/kit/…/plan.tsx"].map((p) => (
        <span key={p} className="text-muted-foreground truncate font-mono text-[8px] leading-3">
          {p}
        </span>
      ))}
      {/* The hero's well at thumb scale: a hairline edge, since the dark code fill is the card's. */}
      <span className="bg-code border-border mt-auto flex h-8 rounded-[3px] border p-1.5">
        {/* The bars are clipped inside the well's padding, on both sides. */}
        <span className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden">
          <span className="bg-muted-foreground/30 block h-1 w-[130%] shrink-0 rounded-full" />
          <span className="bg-muted-foreground/30 block h-1 w-3/5 shrink-0 rounded-full" />
        </span>
      </span>
    </ThumbCard>
  ),
}

export const generalHeroes: Record<string, () => React.ReactNode> = {
  forms: FormsHero,
  "empty-states": EmptyHero,
  loading: LoadingHero,
  "degraded-service": DegradedHero,
  "disabled-and-read-only": DisabledHero,
  "destructive-actions": DestructiveHero,
  status: StatusHero,
  "search-and-filter": SearchHero,
  "keyboard-shortcuts": KeyboardHero,
  onboarding: OnboardingHero,
  "long-content": LongHero,
}

export const generalArt: Record<string, () => React.ReactNode> = {
  ...formsArt,
  ...emptyArt,
  ...loadingArt,
  ...degradedArt,
  ...disabledArt,
  ...destructiveArt,
  ...statusArt,
  ...searchArt,
  ...keyboardArt,
  ...onboardingArt,
  ...longArt,
}

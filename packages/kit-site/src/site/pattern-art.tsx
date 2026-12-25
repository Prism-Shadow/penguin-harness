import * as React from "react"
import { InfoIcon, ShieldAlertIcon, ArrowLeftIcon, ChevronDownIcon, FilterIcon, OctagonXIcon, Trash2Icon, WifiOffIcon, XIcon } from "lucide-react"
import {
  Alert,
  AlertAction,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  Bubble,
  BubbleContent,
  Button,
  Checkbox,
  CodeBlock,
  CodeBlockContent,
  cn,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Kbd,
  Message,
  MessageContent,
  PermissionRule,
  PermissionRuleActions,
  PermissionRuleEffect,
  PermissionRuleExample,
  PermissionRuleExamples,
  PermissionRuleList,
  PermissionRuleMeta,
  PermissionRulePattern,
  Segmented,
  SegmentedItem,
  StatusIcon,
  Trace,
} from "@prismshadow/penguin-kit"

import { generalArt, generalHeroes, generalThumbs } from "./pattern-art-general"
// Two sets of Agent pictures, from two builds. Keep their names apart: when a file and a directory
// shared the name pattern-art-agent, the import resolved to the file and nine pages lost their
// pictures without an error.
import { agentArt as agentArtA, agentHeroes as agentHeroesA, agentThumbs as agentThumbsA } from "./pattern-art-agent"
import { agentArt as agentArtB, agentHeroes as agentHeroesB, agentThumbs as agentThumbsB } from "./pattern-art-agent-b"

const agentHeroes = { ...agentHeroesA, ...agentHeroesB }
const agentThumbs = { ...agentThumbsA, ...agentThumbsB }
const agentArt = { ...agentArtA, ...agentArtB }
import { ToolRow } from "./pattern-art-agent/rows"
import { usePrefs } from "./prefs"
import { sessionAge, sessionClock, sessions, tokenRefresh, type SessionId, type SessionStatus } from "../blocks/demo-data"
import { ThumbCard } from "./pattern-thumb"

/**
 * The pictures of the pattern pages (src/content/patterns): each page's hero, the static pictures
 * of its do and don't, and its thumbnail on /patterns. They are built from kit components and are
 * fully drawn at load; nothing needs a click to show. Copy is in both languages here, since these
 * are site illustrations, not demos an agent copies (those are under src/examples).
 */

type Lang = "en" | "zh"
export const useT = () => {
  const { lang } = usePrefs()
  return React.useCallback((en: string, zh: string) => (lang === "zh" ? zh : en), [lang]) as (en: string, zh: string) => string
}

/** One word for each state, on every picture: the row, the group, the filter. */
const stateWord: Record<SessionStatus, [en: string, zh: string]> = {
  running: ["Running", "运行中"],
  waiting: ["Waiting for approval", "等待审批"],
  done: ["Done", "已完成"],
  failed: ["Failed", "失败"],
}
/** A session's state as the kit's Status: waiting is the hourglass, done the check. */
export const kitStatus = { running: "running", waiting: "pending", done: "success", failed: "error" } as const

/**
 * The sessions of src/blocks/demo-data.ts in the page language, so a picture shows the same title,
 * state and age as the blocks: `meta` is "Running · 14 min", "Done · 10:16", "Failed · yesterday 18:40".
 */
export function useDemo() {
  const { lang } = usePrefs()
  return React.useMemo(() => {
    const zh = lang === "zh"
    const title = (id: SessionId) => sessions[id].title[lang]
    const word = (id: SessionId) => stateWord[sessions[id].status][zh ? 1 : 0]
    const when = (id: SessionId) => {
      const s = sessions[id]
      if (s.status === "running" || s.status === "waiting") return sessionAge(s, lang, true)
      if ("yesterday" in s.when) return zh ? `昨天 ${s.when.yesterday}` : `yesterday ${s.when.yesterday}`
      return sessionClock(s, lang)
    }
    return {
      lang,
      title,
      word,
      when,
      meta: (id: SessionId) => `${word(id)} · ${when(id)}`,
      status: (id: SessionId) => kitStatus[sessions[id].status],
    }
  }, [lang])
}

/** A numbered marker on a hero, matching the numbered list under it (`<Anatomy>`). */
export function Pin({ n, className }: { n: number | string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-pin={n}
      className={cn(
        "bg-foreground text-background pointer-events-none absolute z-10 flex size-5 items-center justify-center rounded-full text-[11px] font-medium tabular-nums shadow-sm",
        className
      )}
    >
      {n}
    </span>
  )
}

/** A short placeholder line inside a wireframe window. */
export function Line({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("bg-muted-foreground/15 dark:bg-muted-foreground/30 block h-1.5 rounded-full", className)} />
}

/** A small app window for wireframe pictures: a header strip and a body. */
function MiniWindow({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("bg-card relative flex aspect-[4/3] flex-col overflow-hidden rounded-lg border", className)}>
      <div className="flex h-4 shrink-0 items-center gap-1 border-b px-2">
        <Line className="w-8" />
      </div>
      <div className="relative flex flex-1 flex-col gap-1.5 p-2">{children}</div>
    </div>
  )
}

/** The sessions behind a banner, a toast or a dialog: the kit's Item list, with real copy.
 *  `skip` leaves one out (the row a toast just archived). */
function SessionItems({ n = 3, skip, cover }: { n?: number; skip?: number; cover?: React.ReactNode }) {
  const d = useDemo()
  // demo-data's finished sessions, newest first; a toast archives the first.
  const rows = (["releaseNotes", "auditImporter", "dependencyAudit", "bumpBaseUi"] as const)
    .map((id) => ({ title: d.title(id), meta: d.meta(id) }))
    .slice(0, n)
    .filter((_, i) => i !== skip)
  const item = (r: (typeof rows)[number]) => (
    <Item size="sm" className="py-2">
      <ItemContent>
        <ItemTitle className="text-xs">{r.title}</ItemTitle>
        <ItemDescription className="text-xs">{r.meta}</ItemDescription>
      </ItemContent>
    </Item>
  )
  if (cover) {
    // A dialog drawn over the list: it starts on the rule under the first row and spans the rows
    // after it, so none of its edges runs through a line of text.
    const [first, ...rest] = rows
    return (
      <ItemGroup>
        {item(first)}
        <ItemSeparator />
        <div className="grid">
          <div className="col-start-1 row-start-1 flex flex-col">
            {rest.map((r, i) => (
              <React.Fragment key={r.title}>
                {i ? <ItemSeparator /> : null}
                {item(r)}
              </React.Fragment>
            ))}
          </div>
          {cover}
        </div>
      </ItemGroup>
    )
  }
  return (
    <ItemGroup>
      {rows.map((r, i) => (
        <React.Fragment key={r.title}>
          {i ? <ItemSeparator /> : null}
          {item(r)}
        </React.Fragment>
      ))}
    </ItemGroup>
  )
}

/** Rows of a list, for the page behind a surface. */
export function Rows({ n = 4 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="flex items-center gap-1.5">
          <span className="bg-muted-foreground/15 size-2 shrink-0 rounded-full" />
          <Line className={i % 2 ? "w-3/5" : "w-4/5"} />
        </span>
      ))}
    </>
  )
}

// A popup drawn still: the flyout fill in dark, as the live one (DESIGN.md §Elevation, DK).
export const floating = "bg-popover dark:bg-(--flyout) text-popover-foreground ring-foreground/10 shadow-md ring-1"
// A dialog: the popover surface, its ring, a transparent border and shadow-64 (DESIGN.md §Elevation).
export const dialogSurface =
  "bg-popover text-popover-foreground ring-foreground/10 shadow-64 border border-transparent ring-1"
// A picture of a modal darkens its scrim to 40% in light, past the 30% overlay token, which fades
// at this size (DESIGN.md §Elevation allows it for scaled-down pictures only).
export const scrim = "bg-black/40 dark:bg-black/65 absolute inset-0"
// A sheet's picture is about the page beside it, so its scrim stays light (DESIGN.md §Elevation).
const sheetScrim = "bg-overlay dark:bg-black/45 absolute inset-0"

/* -------------------------------------------------------------------------------------------- */
/* Surfaces                                                                                      */
/* -------------------------------------------------------------------------------------------- */

const surfaces = [
  { id: "inline", en: "Inline", zh: "内联", forEn: "Detail in place.", forZh: "就地展开细节。" },
  { id: "popover", en: "Popover", zh: "弹出层", forEn: "A few quick settings.", forZh: "几个即时设置。" },
  { id: "sheet", en: "Sheet", zh: "侧边面板", forEn: "A side task, with the page in view.", forZh: "旁支任务，页面仍在眼前。" },
  { id: "dialog", en: "Dialog", zh: "对话框", forEn: "A decision that blocks.", forZh: "必须先做的决定。" },
  { id: "page", en: "Page", zh: "页面", forEn: "A task of its own.", forZh: "独立的任务。" },
] as const

function SurfaceWire({ id, className }: { id: (typeof surfaces)[number]["id"]; className?: string }) {
  return <div className={className}>{surfaceWire(id)}</div>
}

function surfaceWire(id: (typeof surfaces)[number]["id"]) {
  switch (id) {
    case "inline":
      return (
        <MiniWindow>
          <Rows n={1} />
          <span className="bg-muted flex flex-col gap-1 rounded-sm p-1.5">
            <Line className="w-full" />
            <Line className="w-2/3" />
          </span>
          <Rows n={2} />
        </MiniWindow>
      )
    case "popover":
      return (
        <MiniWindow>
          <span className="flex justify-end">
            <span className="bg-muted-foreground/25 h-2 w-6 rounded-sm" />
          </span>
          <Rows n={3} />
          <span className={cn(floating, "absolute top-6 right-2 flex w-[45%] flex-col gap-1 rounded-md p-1.5")}>
            <Line className="w-full" />
            <Line className="w-3/4" />
            <Line className="w-5/6" />
          </span>
        </MiniWindow>
      )
    case "sheet":
      return (
        <MiniWindow>
          <Rows n={4} />
          <span className={sheetScrim} />
          <span className={cn(floating, "absolute inset-y-1 right-1 flex w-1/2 flex-col gap-1.5 rounded-[5px] p-2 shadow-lg")}>
            <Line className="w-3/4" />
            <span className="h-2.5 rounded-[2px] border" />
            <span className="h-2.5 rounded-[2px] border" />
            <span className="mt-auto flex justify-end">
              <span className="bg-primary h-2.5 w-6 rounded-[2px]" />
            </span>
          </span>
        </MiniWindow>
      )
    case "dialog":
      return (
        <MiniWindow>
          <Rows n={4} />
          <span className={scrim} />
          <span className={cn(dialogSurface, "absolute inset-x-[18%] top-[22%] flex flex-col gap-1.5 rounded-md p-2")}>
            <Line className="w-2/3" />
            <Line className="w-full" />
            <span className="mt-0.5 flex justify-end gap-1">
              <span className="h-2.5 w-5 rounded-sm border" />
              <span className="bg-primary h-2.5 w-5 rounded-sm" />
            </span>
          </span>
        </MiniWindow>
      )
    case "page":
      return (
        <MiniWindow>
          <span className="flex items-center gap-1">
            <ArrowLeftIcon aria-hidden="true" className="text-muted-foreground size-2.5" />
            <Line className="w-1/3" />
          </span>
          <span className="bg-muted-foreground/25 block h-2 w-1/2 rounded-full" />
          <Line className="w-full" />
          <Line className="w-5/6" />
          <Line className="w-full" />
          <Line className="w-2/3" />
        </MiniWindow>
      )
  }
}

/** A session opened as a page: its conversation, from the kit's Message and Tool. */
function SessionPage() {
  const t = useT()
  return (
    <div className="flex w-full min-w-0 flex-col gap-3 text-sm">
      <Message align="end">
        <MessageContent>
          <Bubble variant="muted" align="end">
            <BubbleContent>{t("Why does field.test.tsx fail?", "field.test.tsx 为什么失败？")}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Trace>
        <ToolRow verb={["Ran", "运行了"]} target="pnpm test field" ms={2400} />
      </Trace>
      <p className="text-pretty">{t("The label isn’t linked to the input yet. I’ll pass the field’s id to both.", "标签还没有关联到输入框，我把 Field 的 id 传给两者。")}</p>
    </div>
  )
}

/** The five surfaces, from least to most disruptive: one list, opened five ways. */
function SurfacesHero() {
  const t = useT()
  const d = useDemo()
  const [id, setId] = React.useState<(typeof surfaces)[number]["id"]>("inline")
  const scenes: Record<(typeof surfaces)[number]["id"], React.ReactNode> = {
    inline: (
      <SessionList
        detail={
          <div className="bg-muted/50 text-muted-foreground flex flex-col gap-1 border-b px-3 py-2">
            <span className="flex items-center gap-1.5">
              <OctagonXIcon aria-hidden="true" className="text-destructive size-3" />
              {t("1 test failed in the last run", "上次运行有 1 个测试失败")}
            </span>
            <span className="font-mono text-[11px]">packages/kit/test/field.test.tsx</span>
          </div>
        }
      />
    ),
    popover: <ExampleArt name="surface-filter-popover" />,
    sheet: <ExampleArt name="surface-edit-sheet" />,
    dialog: <ExampleArt name="surface-delete-alert" />,
    page: (
      <div className="bg-card flex min-h-56 w-full flex-col gap-3 rounded-lg border p-3 text-xs">
        <span className="text-muted-foreground flex items-center gap-1">
          <ArrowLeftIcon aria-hidden="true" className="size-3" />
          {t("Chats", "对话")}
        </span>
        <span className="font-heading text-sm font-semibold">{d.title("migrate")}</span>
        <SessionPage />
      </div>
    ),
  }
  const current = surfaces.find((s) => s.id === id)!
  return (
    <div className="flex w-full flex-col items-center gap-4 self-start">
      <Segmented
        size="sm"
        value={id}
        onValueChange={(v) => setId(v as typeof id)}
        aria-label={t("Surface", "承载界面")}
        className="max-w-full overflow-x-auto"
      >
        {surfaces.map((s) => (
          <SegmentedItem key={s.id} value={s.id} className="shrink-0 whitespace-nowrap">
            {t(s.en, s.zh)}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className="text-muted-foreground flex w-full max-w-md items-center gap-2 text-xs" aria-hidden="true">
        <span>{t("Keeps the page", "页面照常可用")}</span>
        <span className="bg-border h-px flex-1" />
        <span>{t("Takes over the page", "完全占据页面")}</span>
      </div>
      {/* Every scene sits in one grid cell, centred in the height of the tallest, so a switch moves
          nothing on the page (DESIGN.md §Density and spacing). */}
      <div className="grid w-full max-w-md">
        {surfaces.map((s) => (
          <div
            key={s.id}
            className={cn("col-start-1 row-start-1 flex items-center", s.id !== id && "invisible")}
            inert={s.id !== id}
            aria-hidden={s.id !== id || undefined}
          >
            {scenes[s.id]}
          </div>
        ))}
      </div>
      <p className="text-muted-foreground text-sm">{t(current.forEn, current.forZh)}</p>
    </div>
  )
}

/** A list of sessions behind a surface, in the do and don't pictures. */
function SessionList({
  dim = false,
  detail,
  rowAction,
  selected,
  children,
}: {
  /** Puts the list behind a scrim: a modal's, or the lighter one of a sheet. */
  dim?: boolean | "sheet"
  /** Shown in place under the second row. */
  detail?: React.ReactNode
  /** A control at the end of the last row, the finished session (what a popover opens from). */
  rowAction?: React.ReactNode
  /** Marks the second row as the one being worked on. */
  selected?: boolean
  children?: React.ReactNode
}) {
  const t = useT()
  const d = useDemo()
  // demo-data's sessions, newest first. The second is the one every surface opens.
  const rows = [d.title("fixFlaky"), d.title("migrate"), d.title("releaseNotes")]
  return (
    <div className={cn("bg-card relative w-full overflow-hidden rounded-lg border text-xs", dim && "min-h-56")}>
      <div className="flex items-center justify-between border-b px-3 py-2">
        <span className="font-medium">{t("Chats", "对话")}</span>
        <Button size="xs" variant="outline" tabIndex={-1}>
          <FilterIcon data-icon="inline-start" />
          {t("Filter", "筛选")}
        </Button>
      </div>
      <ul className="flex flex-col">
        {rows.map((r, i) => (
          <React.Fragment key={r}>
            <li
              className={cn(
                "border-b px-3 py-2 last:border-b-0",
                selected && i === 1 && "bg-muted font-medium",
                ((detail && i === 1) || (rowAction && i === 2)) && "flex items-center justify-between"
              )}
            >
              {r}
              {rowAction && i === 2 ? rowAction : null}
              {detail && i === 1 ? <ChevronDownIcon aria-hidden="true" className="text-muted-foreground size-3" /> : null}
            </li>
            {detail && i === 1 ? <li>{detail}</li> : null}
          </React.Fragment>
        ))}
      </ul>
      {dim ? <span className={dim === "sheet" ? sheetScrim : scrim} /> : null}
      {children}
    </div>
  )
}

function FilterOptions() {
  const t = useT()
  return (
    <>
      {[t("Running", "运行中"), t("Waiting for approval", "等待审批"), t("Archived", "已归档")].map((o, i) => (
        <label key={o} className="flex items-center gap-2">
          <Checkbox defaultChecked={i < 2} tabIndex={-1} />
          {o}
        </label>
      ))}
    </>
  )
}

const ownArt: Record<string, () => React.ReactNode> = {
  "surface-filter-popover": () => (
    <SessionList>
      <div className={cn(floating, "absolute top-10 right-3 flex w-44 flex-col gap-2 rounded-lg p-2.5 text-xs")}>
        <FilterOptions />
      </div>
    </SessionList>
  ),
  "surface-filter-dialog": function FilterDialog() {
    const t = useT()
    return (
      <SessionList dim>
        <div className={cn(dialogSurface, "absolute inset-x-6 top-12 flex flex-col gap-2 rounded-xl p-3 text-xs")}>
          <span className="text-sm font-medium">{t("Filter chats", "筛选对话")}</span>
          <FilterOptions />
          <span className="flex justify-end gap-1.5">
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
            <Button size="xs" tabIndex={-1}>
              {t("Apply", "应用")}
            </Button>
          </span>
        </div>
      </SessionList>
    )
  },
  "surface-delete-alert": function DeleteAlert() {
    const t = useT()
    const d = useDemo()
    const h = sessions.releaseNotes.history!
    return (
      <SessionList dim>
        <div className={cn(dialogSurface, "absolute inset-x-5 top-12 flex flex-col gap-1.5 rounded-xl p-3 text-xs")}>
          <span className="text-sm font-medium">{t(`Delete “${d.title("releaseNotes")}”?`, `删除「${d.title("releaseNotes")}」？`)}</span>
          <span className="text-muted-foreground text-pretty">
            {t(`Its ${h.messages} messages and ${h.checkpoints} checkpoints will be deleted. This can’t be undone.`, `它的 ${h.messages} 条消息和 ${h.checkpoints} 个检查点都会被删除，无法恢复。`)}
          </span>
          <span className="mt-1 flex justify-end gap-1.5">
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
            <Button size="xs" variant="destructive" tabIndex={-1}>
              {t("Delete chat", "删除对话")}
            </Button>
          </span>
        </div>
      </SessionList>
    )
  },
  "surface-delete-popover": function DeletePopover() {
    const t = useT()
    return (
      <SessionList
        rowAction={
          <span className="bg-muted -my-1 flex size-5 items-center justify-center rounded-md">
            <Trash2Icon aria-hidden="true" className="size-3" />
          </span>
        }
      >
        <div className={cn(floating, "absolute right-10 bottom-[2.3rem] flex flex-col gap-2 rounded-lg p-2.5 text-xs")}>
          <span>{t("Delete?", "删除？")}</span>
          <Button size="xs" variant="destructive" tabIndex={-1}>
            <Trash2Icon data-icon="inline-start" />
            {t("Delete", "删除")}
          </Button>
        </div>
      </SessionList>
    )
  },
  "surface-edit-sheet": function EditSheet() {
    const t = useT()
    const d = useDemo()
    return (
      <SessionList dim="sheet" selected>
        <div className={cn(floating, "absolute inset-y-1.5 right-1.5 flex w-[55%] flex-col gap-2 rounded-xl p-3 shadow-lg")}>
          <span className="flex items-center justify-between text-sm font-medium">
            {t("Edit chat", "编辑对话")}
            <XIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
          </span>
          <Input className="h-7 text-xs" defaultValue={d.title("migrate")} tabIndex={-1} readOnly />
          <span className="flex justify-end">
            <Button size="xs" tabIndex={-1}>
              {t("Save", "保存")}
            </Button>
          </span>
        </div>
      </SessionList>
    )
  },
  "surface-edit-dialog": function EditDialog() {
    const t = useT()
    const d = useDemo()
    return (
      <SessionList dim>
        <div className={cn(dialogSurface, "absolute inset-x-6 top-12 flex flex-col gap-2 rounded-xl p-3")}>
          <span className="text-sm font-medium">{t("Edit chat", "编辑对话")}</span>
          <Input className="h-7 text-xs" defaultValue={d.title("migrate")} tabIndex={-1} readOnly />
          <span className="flex justify-end gap-1.5">
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
            <Button size="xs" tabIndex={-1}>
              {t("Save", "保存")}
            </Button>
          </span>
        </div>
      </SessionList>
    )
  },
  "surface-details-inline": function DetailsInline() {
    const t = useT()
    return (
      <div className="bg-card flex w-full flex-col gap-2 rounded-lg border p-3 text-xs">
        <Alert variant="destructive">
          <OctagonXIcon />
          <AlertTitle>{t("The run failed", "运行失败")}</AlertTitle>
          <AlertDescription>
            <span>
              <code className="font-mono">pnpm test field</code>
              {t(" exited with code 1.", " 以退出码 1 结束。")}
            </span>
          </AlertDescription>
        </Alert>
        <span className="text-muted-foreground flex items-center gap-1">
          <ChevronDownIcon aria-hidden="true" className="size-3.5" />
          {t("Hide the log", "隐藏日志")}
        </span>
        <pre className="bg-code text-code-foreground ring-foreground/5 rounded-lg p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap ring-1">
          {"FAIL packages/kit/test/field.test.tsx\n  ✕ links the label to the control (31 ms)"}
        </pre>
      </div>
    )
  },
  "surface-details-dialog": function DetailsDialog() {
    const t = useT()
    return (
      // The dialog is in the flow, so the window grows with it and its bottom edge is always inside.
      <div className="bg-card relative min-h-40 w-full overflow-hidden rounded-lg border text-xs">
        <Alert variant="destructive" className="absolute inset-x-3 top-3 w-auto">
          <OctagonXIcon />
          <AlertTitle>{t("The run failed", "运行失败")}</AlertTitle>
        </Alert>
        <span className={scrim} />
        <div className={cn(dialogSurface, "relative mx-5 mt-14 mb-5 flex min-w-0 flex-col gap-1.5 rounded-xl p-3")}>
          <span className="flex items-center justify-between text-sm font-medium">
            {t("Log", "日志")}
            <XIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
          </span>
          <pre className="scroll-fade-x overflow-hidden font-mono text-[11px] leading-relaxed whitespace-pre">
            {"FAIL packages/kit/test/field.test.tsx\n  ✕ links the label to the control (31 ms)"}
          </pre>
        </div>
      </div>
    )
  },

  /* ------------------------------------------------------------------------------------------ */
  /* Notifications                                                                               */
  /* ------------------------------------------------------------------------------------------ */

  "notify-banner": function NotifyBanner() {
    const t = useT()
    return (
      <div className="bg-card w-full overflow-hidden rounded-lg border text-xs">
        <AlertBanner variant="warning">
          <WifiOffIcon />
          <AlertDescription>{t("You’re offline. Changes save when you reconnect.", "你已离线，重新连接后才会保存。")}</AlertDescription>
          <AlertAction>
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Retry", "重试")}
            </Button>
          </AlertAction>
        </AlertBanner>
        <SessionItems />
      </div>
    )
  },
  "notify-toast-offline": function NotifyToastOffline() {
    const t = useT()
    return (
      <div className="bg-card relative w-full overflow-hidden rounded-lg border text-xs">
        <div className="pb-14">
          <SessionItems />
        </div>
        <StaticToast className="absolute right-2 bottom-2 left-8" icon={<WifiOffIcon />} title={t("You’re offline", "你已离线")} />
      </div>
    )
  },
  "notify-field-inline": function NotifyFieldInline() {
    const t = useT()
    return (
      <div className="bg-card flex w-full flex-col gap-3 rounded-lg border p-3 text-xs">
        <Field>
          <FieldLabel>{t("API key", "API 密钥")}</FieldLabel>
          <Input aria-invalid defaultValue="sk-or-v1-8f2c…" tabIndex={-1} readOnly />
          <FieldError className="break-keep text-pretty">{t("This key was revoked. Create a new one and paste it here.", "这个密钥已被吊销，请新建一个后粘贴到这里。")}</FieldError>
        </Field>
        <span className="flex justify-end">
          <Button size="sm" tabIndex={-1}>
            {t("Save", "保存")}
          </Button>
        </span>
      </div>
    )
  },
  "notify-field-toast": function NotifyFieldToast() {
    const t = useT()
    return (
      <div className="bg-card relative flex w-full flex-col gap-3 rounded-lg border p-3 pb-16 text-xs">
        <Field>
          <FieldLabel>{t("API key", "API 密钥")}</FieldLabel>
          <Input defaultValue="sk-or-v1-8f2c…" tabIndex={-1} readOnly />
        </Field>
        <StaticToast className="absolute right-2 bottom-2 left-8" icon={<OctagonXIcon className="text-destructive" />} title={t("Something went wrong", "出错了")} />
      </div>
    )
  },
  "notify-toast-undo": function NotifyToastUndo() {
    const t = useT()
    return (
      <div className="bg-card relative w-full overflow-hidden rounded-lg border text-xs">
        <div className="pb-14">
          <SessionItems skip={0} />
        </div>
        <StaticToast className="absolute right-2 bottom-2 left-2" title={t("Archived “Release notes”", "已归档「发布说明」")} action={t("Undo", "撤销")} />
      </div>
    )
  },
  "notify-dialog-success": function NotifyDialogSuccess() {
    const t = useT()
    return (
      <div className="bg-card relative w-full overflow-hidden rounded-lg border text-xs">
        <div className="pb-6">
          <SessionItems
            n={4}
            skip={0}
            cover={
              // Over the scrim (a later sibling), from the first row's rule to the list's end.
              <div className={cn(dialogSurface, "relative z-10 col-start-1 row-start-1 mx-2 flex flex-col gap-2 rounded-xl p-3")}>
                <span className="text-sm font-medium">{t("Success!", "成功！")}</span>
                <span className="text-muted-foreground">{t("The chat was archived successfully.", "对话已成功归档。")}</span>
                <span className="mt-auto flex justify-end">
                  <Button size="xs" tabIndex={-1}>
                    {t("OK", "确定")}
                  </Button>
                </span>
              </div>
            }
          />
        </div>
        <span className={scrim} />
      </div>
    )
  },
  ...agentArt,
}

const art: Record<string, () => React.ReactNode> = { ...ownArt, ...generalArt }

/** A toast drawn in place: the kit's toast look, without the toast manager. */
export function StaticToast({
  icon,
  title,
  action,
  timer,
  className,
}: {
  icon?: React.ReactNode
  title: string
  action?: string
  /** Shows the bar of a toast that closes on a timer. */
  timer?: boolean
  className?: string
}) {
  return (
    <div className={cn(floating, "flex flex-col overflow-hidden rounded-2xl text-sm shadow-lg", className)}>
      {/* The title wraps rather than cut the name it reports; icon and action sit on its first line. */}
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        {icon ? <span className="flex h-6 shrink-0 items-center [&_svg]:size-4">{icon}</span> : null}
        <span className="min-w-0 flex-1 py-0.5 font-medium text-pretty wrap-break-word">{title}</span>
        {action ? (
          <Button size="xs" variant="outline" tabIndex={-1} className="shrink-0">
            {action}
          </Button>
        ) : null}
      </div>
      {timer ? (
        <span className="bg-muted h-0.5 w-full">
          <span className="bg-muted-foreground/40 block h-full w-1/3" />
        </span>
      ) : null}
    </div>
  )
}

/** Everything a page can show at once, numbered as in the list under it. */
function NotificationsHero() {
  const t = useT()
  return (
    <div className="relative ml-8 w-[calc(100%-2rem)] max-w-xl text-sm sm:ml-0 sm:w-full">
      <div className="bg-card ring-foreground/10 rounded-xl ring-1">
        <div className="relative">
          <AlertBanner variant="warning" className="rounded-t-xl">
            <WifiOffIcon />
            <AlertDescription>{t("You’re offline. Changes save when you reconnect.", "你已离线，重新连接后才会保存。")}</AlertDescription>
            <AlertAction>
              <Button size="xs" variant="outline" tabIndex={-1}>
                {t("Retry", "重试")}
              </Button>
            </AlertAction>
          </AlertBanner>
          <Pin n={1} className="top-1/2 -left-8 -translate-y-1/2" />
        </div>
        <div className="flex flex-col gap-4 p-4">
          <span className="font-heading text-base font-medium">OpenRouter</span>
          <div className="relative">
            <Alert>
              <InfoIcon />
              <AlertTitle className="font-normal">{t("Keys are stored on this machine only.", "密钥只保存在本机上。")}</AlertTitle>
            </Alert>
            <Pin n={2} className="top-1/2 -left-12 -translate-y-1/2" />
          </div>
          <div className="relative">
            <Field>
              <FieldLabel>{t("API key", "API 密钥")}</FieldLabel>
              <Input aria-invalid defaultValue="sk-or-v1-8f2c…" tabIndex={-1} readOnly />
              <FieldError className="break-keep text-pretty">
                {t("This key was revoked. Create a new one and paste it here.", "这个密钥已被吊销，请新建一个后粘贴到这里。")}
              </FieldError>
            </Field>
            <Pin n={3} className="bottom-0 -left-12" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <Pin n={4} className="static -ml-8 sm:ml-0" />
        <StaticToast className="min-w-0 flex-1 @sm/art:w-80 @sm/art:flex-none" title={t("Archived “Release notes”", "已归档「发布说明」")} action={t("Undo", "撤销")} />
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Tool approval                                                                                 */
/* -------------------------------------------------------------------------------------------- */

// demo-data's token-refresh run asks to run its tests; the project rule covers pnpm test and nothing longer.
const { testCommand: command, testRule: rule } = tokenRefresh

type ApprovalState = "waiting" | "allowed" | "blocked" | "rules"

function ApprovalHero() {
  const t = useT()
  const [state, setState] = React.useState<ApprovalState>("waiting")
  const [scope, setScope] = React.useState("once")
  const states: { id: ApprovalState; label: string }[] = [
    { id: "waiting", label: t("Waiting", "待审批") },
    { id: "allowed", label: t("Allowed", "已允许") },
    { id: "blocked", label: t("Blocked", "已拦截") },
    { id: "rules", label: t("Rules", "规则") },
  ]
  const stage = (id: ApprovalState, node: React.ReactNode) => (
    <div
      key={id}
      className={cn("col-start-1 row-start-1 flex min-w-0 flex-col justify-center gap-3", id !== state && "invisible")}
      inert={id !== state}
      aria-hidden={id !== state || undefined}
    >
      {node}
    </div>
  )
  return (
    <div className="flex w-full flex-col items-center gap-6 self-start">
      <Segmented size="sm" value={state} onValueChange={(v) => setState(v as ApprovalState)} aria-label={t("State", "状态")}>
        {states.map((s) => (
          <SegmentedItem key={s.id} value={s.id}>
            {s.label}
          </SegmentedItem>
        ))}
      </Segmented>
      {/* Every state sits in one grid cell, centred in the height of the tallest, so a switch moves
          nothing on the page (DESIGN.md §Density and spacing). */}
      <div className="grid w-full max-w-md grid-cols-[minmax(0,1fr)] pl-8 sm:pl-0">
        {stage("waiting", (
          <>
            <ToolRow state="approval-requested" verb={["Run", "运行"]} target={command} />
            <Confirmation state="approval-requested">
              <ConfirmationTitle>{t("Allow the agent to run this command?", "允许 Agent 运行这条命令吗？")}</ConfirmationTitle>
              <ConfirmationRequest className="relative">
                <CodeBlock size="sm">
                  <CodeBlockContent wrap>{command}</CodeBlockContent>
                </CodeBlock>
                <Pin n={1} className="top-1/2 -left-10 -translate-y-1/2" />
              </ConfirmationRequest>
              <ConfirmationScope value={scope} onValueChange={(v) => setScope(v as string)} className="relative">
                <ConfirmationScopeItem value="once">{t("Only this time", "仅本次允许")}</ConfirmationScopeItem>
                <ConfirmationScopeItem value="session">{t("For this session", "本会话内允许")}</ConfirmationScopeItem>
                <ConfirmationScopeItem
                  value="project"
                  description={
                    <span className="relative flex flex-col gap-1.5">
                      <span className="text-pretty">
                        {t("Saves", "将")} <code className="font-mono">{rule}</code>
                        {t(", which matches:", " 保存为规则，匹配：")}
                      </span>
                      <Pin n={3} className="top-0 -left-16" />
                      <PermissionRuleExamples>
                        <PermissionRuleExample matched>{command}</PermissionRuleExample>
                        <PermissionRuleExample matched>pnpm test</PermissionRuleExample>
                        <PermissionRuleExample>pnpm testing</PermissionRuleExample>
                      </PermissionRuleExamples>
                    </span>
                  }
                >
                  {t("Always, in this project", "在本项目中始终允许")}
                </ConfirmationScopeItem>
                <Pin n={2} className="top-0 -left-10" />
              </ConfirmationScope>
              <ConfirmationActions className="flex-wrap items-center">
                <Pin n={4} className="static" />
                <ConfirmationAction decision="deny" onClick={() => setState("blocked")}>
                  {t("Deny", "拒绝")}
                </ConfirmationAction>
                <ConfirmationAction decision="allow" onClick={() => setState("allowed")}>
                  {t("Allow", "允许")}
                </ConfirmationAction>
              </ConfirmationActions>
            </Confirmation>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Pin n={5} className="static" />
              <Button size="sm" variant="secondary" tabIndex={-1} className="rounded-full px-3">
                {t("1 more waiting", "还有 1 项待审批")}
                <Kbd aria-hidden="true">J</Kbd>
              </Button>
            </div>
          </>
        ))}
        {stage("allowed", (
          <>
            <p className="text-sm">{t("I’ll run the auth tests.", "我来运行认证相关的测试。")}</p>
            <ToolRow verb={["Ran", "运行了"]} target={command} ms={2400} />
            {/* The outcome belongs to the tool row above: no icon of its own, set under its text, as
                the Blocked state's outcome is. */}
            <p className="text-muted-foreground pl-6 text-sm break-keep text-pretty">
                {scope === "once" ? (
                  t("Allowed only this time", "已允许（仅本次）")
                ) : scope === "session" ? (
                  t("Allowed for this session", "已在本会话内允许")
                ) : (
                  <>
                    {t("Allowed in this project, and saved", "已在本项目中允许，并保存了")} <code className="font-mono">{rule}</code>
                  </>
                )}
            </p>
            <p className="text-sm">
              {t(`All ${tokenRefresh.tests} tests in `, "")}
              <code className="font-mono">src/auth</code>
              {t(" pass.", ` 的 ${tokenRefresh.tests} 个测试全部通过。`)}
            </p>
          </>
        ))}
        {stage("blocked", (
          <>
            <PermissionRuleList>
              <PermissionRule effect="deny">
                <PermissionRuleEffect />
                <PermissionRulePattern>Bash(git push --force *)</PermissionRulePattern>
              </PermissionRule>
            </PermissionRuleList>
            <p className="text-sm">{t("I’ll force-push the fix to main.", "我把这个修复强制推送到 main。")}</p>
            <ToolRow state="output-denied" verb={["Run", "运行"]} target="git push --force origin main" />
            <p className="text-muted-foreground pl-6 text-sm break-keep text-pretty">
              <span>
                {t("Blocked by", "已被")}{" "}
                {/* The chip and the period after it wrap as one: a line never starts with a lone '.'. */}
                <span className="whitespace-nowrap">
                  <code className="font-mono">Bash(git push --force *)</code>
                  {t(".", "")}
                </span>
                {t(" You weren’t asked.", " 拦截，没有询问你。")}
              </span>
            </p>
            <p className="text-sm">{t("The push was blocked, so I’ll push to a new branch instead.", "推送被拦截了，我改为推送到一个新分支。")}</p>
          </>
        ))}
        {stage("rules", <SavedRules />)}
      </div>
    </div>
  )
}

function SavedRules() {
  const t = useT()
  const rules = [
    { effect: "deny" as const, pattern: "Bash(git push --force *)", meta: t("This project", "本项目") },
    { effect: "ask" as const, pattern: "Bash(pnpm publish *)", meta: t("This project", "本项目") },
    { effect: "allow" as const, pattern: rule, meta: t("This project, added today", "本项目，今天添加") },
    { effect: "allow" as const, pattern: "WebFetch(domain:github.com)", meta: t("Every project", "所有项目") },
  ]
  return (
    <PermissionRuleList>
      {rules.map((r) => (
        <PermissionRule key={r.pattern} effect={r.effect}>
          <PermissionRuleEffect />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {/* A rule is read whole (a cut one loses its `--force`): in a narrow frame it takes a second
                line, broken only at a space or after '(' / ':', never inside a token. */}
            <PermissionRulePattern title={r.pattern} className="@max-sm/art:overflow-visible @max-sm/art:whitespace-normal @max-sm/art:break-normal">
              <RuleBreaks pattern={r.pattern} />
            </PermissionRulePattern>
            <PermissionRuleMeta>{r.meta}</PermissionRuleMeta>
          </div>
          <PermissionRuleActions>
            <Button variant="ghost" size="icon-sm" tabIndex={-1} aria-label={`${t("Remove", "移除")} ${r.pattern}`}>
              <Trash2Icon />
            </Button>
          </PermissionRuleActions>
        </PermissionRule>
      ))}
    </PermissionRuleList>
  )
}

/** A rule pattern whose only break points are its spaces and the ends of `(` and `:`. */
function RuleBreaks({ pattern }: { pattern: string }) {
  return pattern.split(" ").map((word, i) => (
    <React.Fragment key={i}>
      {i ? " " : null}
      {word.split(/(?<=[(:])/).map((part, j) => (
        <React.Fragment key={j}>
          {j ? <wbr /> : null}
          <span className="whitespace-nowrap">{part}</span>
        </React.Fragment>
      ))}
    </React.Fragment>
  ))
}

/* -------------------------------------------------------------------------------------------- */
/* Thumbnails for /patterns                                                                      */
/* -------------------------------------------------------------------------------------------- */

function ApprovalThumb() {
  return (
    <ThumbCard>
      <span className="flex items-center gap-1.5">
        <ShieldAlertIcon aria-hidden="true" className="text-warning-mark size-3" />
        <Line className="w-3/4" />
      </span>
      <span className="bg-code ring-foreground/10 flex h-5 items-center rounded-md px-2 ring-1">
        <span className="bg-muted-foreground/40 block h-1.5 w-2/3 rounded-full" />
      </span>
      <span className="flex flex-col gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex items-center gap-1.5">
            <span className={cn("border-control-edge size-2 rounded-full border", i === 0 && "border-foreground border-[3px]")} />
            <Line className={i === 2 ? "w-3/5" : "w-2/5"} />
          </span>
        ))}
      </span>
      <span className="flex justify-end gap-1">
        <span className="h-3 w-7 rounded-full border" />
        <span className="bg-primary h-3 w-7 rounded-full" />
      </span>
    </ThumbCard>
  )
}

function SurfacesThumb() {
  return (
    <SurfaceWire id="sheet" className="w-44" />
  )
}

function NotificationsThumb() {
  return (
    <ThumbCard flush>
      <span className="bg-muted flex h-4 items-center gap-1 border-b px-2">
        <WifiOffIcon aria-hidden="true" className="text-warning-mark size-2.5" />
        <Line className="w-1/2" />
      </span>
      <span className="flex flex-col gap-1.5 p-2">
        <Line className="w-1/3" />
        <span className="border-destructive h-3 rounded-[2px] border" />
        <span className="flex items-center gap-1">
          <OctagonXIcon aria-hidden="true" className="text-destructive size-2.5" />
          <Line className="w-1/2" />
        </span>
      </span>
      <span className={cn(floating, "absolute right-1.5 bottom-1.5 flex h-4 w-24 items-center gap-1 rounded-md px-1.5")}>
        <Line className="w-2/3" />
      </span>
    </ThumbCard>
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Design principles (src/content/design/principles.mdx)                                         */
/* -------------------------------------------------------------------------------------------- */

/** One header row of an app window in one language: the logo, a title, and the view's one gold
 *  button. */
function BrandStrip({ zh }: { zh: boolean }) {
  return (
    <figure lang={zh ? "zh-CN" : "en"} className="bg-background overflow-hidden rounded-lg border">
      <figcaption className="bg-muted text-muted-foreground flex h-7 items-center border-b px-3 text-xs">
        {zh ? "中文" : "English"}
      </figcaption>
      <div className="flex items-center gap-2 p-3">
        <img src="/penguin-logo.svg" alt="" className="size-5 shrink-0 rounded-[5px]" />
        <span className="min-w-0 truncate text-sm font-medium">{zh ? "3 个 Agent 运行中" : "3 agents running"}</span>
        <Button size="sm" tabIndex={-1} className="bg-brand text-brand-foreground hover:bg-brand/90 ms-auto shrink-0">
          {zh ? "新建 Agent" : "New agent"}
        </Button>
      </div>
    </figure>
  )
}

/**
 * The five principles on one picture, each pin in the left gutter beside what it marks, never on
 * a logo or a control: 1 the one row that waits (the only colour in the list), 2 its 32px
 * controls, 3 the card (its edge and radius, at its last row), 4 a view's one gold button beside
 * the logo, 5 the same row in the other language. 4 and 5 keep their strips in both languages:
 * the page's own language comes first.
 */
function PrinciplesHero() {
  const t = useT()
  const d = useDemo()
  const zh = d.lang === "zh"
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 text-sm">
      <div className="bg-card rounded-xl border">
        <Item size="sm">
          <ItemContent>
            <ItemTitle>{d.title("migrate")}</ItemTitle>
            <ItemDescription>{d.meta("migrate")}</ItemDescription>
          </ItemContent>
        </Item>
        <ItemSeparator />
        <div className="flex flex-col gap-3 pb-3">
          <div className="relative">
            <Pin n={1} className="top-1/2 -left-8 -translate-y-1/2" />
            <Item size="sm">
              <ItemMedia variant="icon">
                <StatusIcon status="pending" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{d.title("fixFlaky")}</ItemTitle>
                <ItemDescription>{t("Wants to run a command", "想运行一条命令")}</ItemDescription>
              </ItemContent>
            </Item>
          </div>
          <div className="flex flex-col gap-3 px-3">
            <CodeBlock size="sm" className="rounded-xl" lang="en">
              <CodeBlockContent wrap>git push origin fix/flaky-e2e</CodeBlockContent>
            </CodeBlock>
            <div className="relative flex items-center justify-end gap-2">
              <Pin n={2} className="top-1/2 -left-11 -translate-y-1/2" />
              <Button variant="outline" tabIndex={-1}>
                {t("Deny", "拒绝")}
              </Button>
              <Button tabIndex={-1}>{t("Allow once", "仅本次允许")}</Button>
            </div>
          </div>
        </div>
        <ItemSeparator />
        <div className="relative">
          <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" />
          <Item size="sm">
            <ItemMedia variant="icon">
              <StatusIcon status="success" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{d.title("releaseNotes")}</ItemTitle>
              <ItemDescription>{d.meta("releaseNotes")}</ItemDescription>
            </ItemContent>
          </Item>
        </div>
      </div>
      {[zh, !zh].map((stripZh, i) => (
        <div key={i} className="relative">
          {/* Beside the strip's own row, under its language bar. */}
          <Pin n={4 + i} className="top-[calc(50%+0.875rem)] -left-8 -translate-y-1/2" />
          <BrandStrip zh={stripZh} />
        </div>
      ))}
      <p className="text-muted-foreground text-center text-sm break-keep text-pretty">
        {t("One gold button per view, whichever the language.", "每个视图只有一个金色按钮，中英文都一样。")}
      </p>
    </div>
  )
}

const heroes: Record<string, () => React.ReactNode> = {
  principles: PrinciplesHero,
  "tool-approval": ApprovalHero,
  "choosing-a-surface": SurfacesHero,
  "notification-hierarchy": NotificationsHero,
  ...generalHeroes,
  ...agentHeroes,
}

const thumbs: Record<string, () => React.ReactNode> = {
  "tool-approval": ApprovalThumb,
  "choosing-a-surface": SurfacesThumb,
  "notification-hierarchy": NotificationsThumb,
  ...generalThumbs,
  ...agentThumbs,
}

export const hasHero = (name: string) => name in heroes
export const hasArt = (name: string) => name in art || name in agentArt

export function HeroArt({ name }: { name: string }) {
  const Comp = heroes[name]
  return Comp ? <Comp /> : null
}

export function ThumbArt({ name }: { name: string }) {
  const Comp = thumbs[name]
  return Comp ? <Comp /> : null
}

export function ExampleArt({ name }: { name: string }) {
  const Comp = art[name] ?? agentArt[name]
  return Comp ? <Comp /> : null
}

export type { Lang }

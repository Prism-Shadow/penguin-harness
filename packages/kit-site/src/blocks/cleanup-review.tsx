import * as React from "react"
import { BroomIcon } from "kubai-icons-react"

import {
  BreadcrumbTrail,
  Button,
  Checkbox,
  ConfirmDialog,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupHeader,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
  Status,
  Truncate,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import { NavIcon } from "../site/nav-icon"

import { sessionAge, sessions, type Lang, type SessionId } from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "What can be deleted, checked by the person first",
    zh: "删除前先核对的清理列表",
  },
  category: "lists",
  height: 800,
  replaces: "The Web App's cleanup page (plugins/storage/src/web/storage-review-*.tsx)",
}

const copy = {
  en: {
    trail: ["Storage & backup", "Clean up temporary files"],
    location: "You are here",
    lead: "Only files that can be made again. Check them before anything is deleted.",
    count: (n: number) => (n === 1 ? "1 item" : `${n} items`),
    selectAll: "Select all",
    deselectAll: "Deselect all",
    busy: { running: "Running", waiting: "Waiting for your approval" },
    selected: (n: number, size: string) => `${n} selected, ${size}`,
    nothing: "Nothing selected",
    clean: "Nothing left to clean up",
    delete: "Delete",
    ask: (n: number) => (n === 1 ? "Delete 1 item?" : `Delete ${n} items?`),
    what: (size: string) => `This frees ${size} and can’t be undone.`,
    worktrees: "Chat worktrees",
    worktreesNote: "Changes that aren’t committed are deleted too. Branches stay.",
    caches: "Caches",
    cache: ["Model downloads", "Screenshots"],
    days: ["Yesterday", "Today"],
  },
  zh: {
    trail: ["存储与备份", "清理临时文件"],
    location: "当前位置",
    lead: "只列出可以再生的文件，删除前先在这里核对。",
    count: (n: number) => `${n} 项`,
    selectAll: "全选",
    deselectAll: "取消全选",
    busy: { running: "运行中", waiting: "等你审批" },
    selected: (n: number, size: string) => `已选 ${n} 项，${size}`,
    nothing: "没有选中任何项",
    clean: "没有可以清理的文件",
    delete: "删除",
    ask: (n: number) => `删除 ${n} 项？`,
    what: (size: string) => `所选的项会被永久删除，释放约 ${size}。`,
    worktrees: "对话的工作树",
    worktreesNote: "没有提交的改动会一起删除，分支会保留。",
    caches: "缓存",
    cache: ["模型下载", "截图"],
    days: ["昨天", "今天"],
  },
}

/** `busy`: a chat still uses it, so it cannot be picked. */
type Entry = { id: string; title: string; meta: string; time: string; size: number; busy?: "running" | "waiting" }
type Group = { id: string; name: string; note?: string; items: Entry[] }

/** The worktree of a chat in the shared list (demo-data.ts). */
function worktree(id: SessionId, size: number, lang: Lang): Entry {
  const chat = sessions[id]
  const age = sessionAge(chat, lang, true)
  return {
    id,
    title: chat.title[lang],
    meta: chat.project,
    time: lang === "zh" ? `${age}前` : `${age} ago`,
    size,
    busy: chat.status === "running" || chat.status === "waiting" ? chat.status : undefined,
  }
}

function groupsIn(lang: Lang): Group[] {
  const t = copy[lang]
  return [
    {
      id: "worktrees",
      name: t.worktrees,
      note: t.worktreesNote,
      items: [worktree("auditImporter", 1.4e9, lang), worktree("fixFlaky", 812e6, lang), worktree("migrate", 640e6, lang)],
    },
    {
      id: "caches",
      name: t.caches,
      items: [
        { id: "models", title: t.cache[0], meta: "~/Library/Caches/PenguinHarness/models", time: t.days[0], size: 3.2e9 },
        { id: "shots", title: t.cache[1], meta: "~/Library/Caches/PenguinHarness/shots", time: t.days[1], size: 96e6 },
      ],
    },
  ]
}

const sizeOf = (items: Entry[]) => {
  const bytes = items.reduce((sum, item) => sum + item.size, 0)
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
}

export default function CleanupReview() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [gone, setGone] = React.useState<string[]>([])
  const [picked, setPicked] = React.useState<string[]>(["auditImporter", "models"])
  const [asking, setAsking] = React.useState(false)
  const groups = groupsIn(lang)
    .map((group) => ({ ...group, items: group.items.filter((item) => !gone.includes(item.id)) }))
    .filter((group) => group.items.length > 0)
  const chosen = groups.flatMap((group) => group.items).filter((item) => picked.includes(item.id))

  const pick = (ids: string[], on: boolean) => setPicked((all) => [...all.filter((id) => !ids.includes(id)), ...(on ? ids : [])])

  return (
    <PageBar className="h-svh">
      <div className="flex h-full flex-col">
        <PageFrame className="scroll-fade-y min-h-0 flex-1" contentClassName="max-w-3xl gap-6">
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle render={<div />}>
                <BreadcrumbTrail items={t.trail.map((label) => ({ label }))} aria-label={t.location} />
              </PageHeaderTitle>
            </PageHeaderContent>
          </PageHeader>
          <SettingsHero>
            <SettingsHeroMedia>
              <NavIcon icon={BroomIcon} box={40} />
            </SettingsHeroMedia>
            <SettingsHeroTitle>{t.trail[1]}</SettingsHeroTitle>
            <SettingsHeroDescription>{groups.length > 0 ? t.lead : t.clean}</SettingsHeroDescription>
          </SettingsHero>
          {groups.map((group) => {
            const free = group.items.filter((item) => !item.busy).map((item) => item.id)
            const all = free.length > 0 && free.every((id) => picked.includes(id))
            return (
              <InsetGroup key={group.id}>
                <InsetGroupHeader>
                  <div>
                    <InsetGroupLabel>{group.name}</InsetGroupLabel>
                    <InsetGroupDescription className="tabular-nums">
                      {t.count(group.items.length)} · {sizeOf(group.items)}
                    </InsetGroupDescription>
                  </div>
                  <InsetGroupAction>
                    <Button variant="ghost" size="sm" disabled={free.length === 0} onClick={() => pick(free, !all)}>
                      {all ? t.deselectAll : t.selectAll}
                    </Button>
                  </InsetGroupAction>
                </InsetGroupHeader>
                {group.note ? <InsetGroupDescription>{group.note}</InsetGroupDescription> : null}
                <InsetGroupContent>
                  {group.items.map((item) => (
                    <Row key={item.id} item={item} checked={picked.includes(item.id)} onCheck={(on) => pick([item.id], on)} />
                  ))}
                </InsetGroupContent>
              </InsetGroup>
            )
          })}
        </PageFrame>
        {/* What is picked and what it frees stay on screen while the list scrolls. */}
        <PageFrame className="h-auto flex-none" contentClassName="max-w-3xl pt-1 pb-4">
          <InsetGroup>
            <InsetGroupContent>
              <Item size="sm">
                <ItemContent>
                  <span aria-live="polite" className="text-muted-foreground tabular-nums">
                    {chosen.length > 0 ? t.selected(chosen.length, sizeOf(chosen)) : t.nothing}
                  </span>
                </ItemContent>
                <ItemActions beside>
                  <Button variant="destructive" size="sm" disabled={chosen.length === 0} onClick={() => setAsking(true)}>
                    {t.delete}
                  </Button>
                </ItemActions>
              </Item>
            </InsetGroupContent>
          </InsetGroup>
        </PageFrame>
      </div>
      <ConfirmDialog
        open={asking}
        title={t.ask(chosen.length)}
        description={t.what(sizeOf(chosen))}
        confirmLabel={t.delete}
        variant="destructive"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setGone([...gone, ...picked])
          setPicked([])
          setAsking(false)
        }}
      />
    </PageBar>
  )
}

/** The whole row is the checkbox's label. One that is in use says why it cannot be picked. */
function Row({ item, checked, onCheck }: { item: Entry; checked: boolean; onCheck: (on: boolean) => void }) {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <Item size="sm" render={<label />}>
      <ItemMedia>
        <Checkbox checked={checked} disabled={item.busy !== undefined} onCheckedChange={onCheck} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="font-normal">{item.title}</ItemTitle>
        <MetaLine>
          <MetaLineItem className="min-w-0 shrink">
            {/* A path is told by its end, so it is cut in the middle. */}
            <Truncate position="middle">{item.meta}</Truncate>
          </MetaLineItem>
          <MetaLineItem className="shrink-0 last:shrink-0 last:overflow-visible">
            {item.busy ? <Status status={item.busy === "running" ? "running" : "pending"}>{t.busy[item.busy]}</Status> : item.time}
          </MetaLineItem>
        </MetaLine>
      </ItemContent>
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{sizeOf([item])}</span>
    </Item>
  )
}

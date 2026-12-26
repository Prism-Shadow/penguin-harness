import * as React from "react"
import { FolderIcon, Trash2Icon } from "lucide-react"

import { AgentAvatar, Button, ConfirmDialog, Item, ItemContent, ItemGroup, ItemMedia, ItemTitle, useKitLocale } from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "Delete confirmation that lists what it affects",
    zh: "列出影响范围的删除确认",
  },
  category: "settings",
  height: 560,
  replaces: "The Web App's uninstall and delete questions (library/agent/src/web/agents/agent-plugin-actions.tsx)",
}

/** A row is an Agent, drawn as its own mascot (AgentAvatar), or a folder. */
type Reached = { name: string; where: string } & ({ agent: string } | { icon: typeof FolderIcon })

const copy = {
  en: {
    screen: "Delete a skill",
    trigger: "Delete skill",
    title: "Delete the “web-research” skill?",
    lead: (n: number) => `${n} agents and folders use it. They keep working without it, but stop searching the web.`,
    list: "What this deletion reaches",
    more: (n: number) => `and ${n} more`,
    reached: [
      { name: "Notes Agent", where: "Mia’s project", agent: "agent_notes" },
      { name: "Release Writer", where: "Mia’s project", agent: "agent_release_writer" },
      { name: "Triage Bot", where: "Support", agent: "agent_triage" },
      { name: "design-review", where: "Shared folder", icon: FolderIcon },
      { name: "weekly-reports", where: "Shared folder", icon: FolderIcon },
    ] as Reached[],
  },
  zh: {
    screen: "删除技能",
    trigger: "删除技能",
    title: "删除「web-research」技能？",
    lead: (n: number) => `有 ${n} 个 Agent 和文件夹在用它。删除后它们照常工作，只是不再搜索网页。`,
    list: "这次删除会波及的内容",
    more: (n: number) => `还有 ${n} 项`,
    reached: [
      { name: "Notes Agent", where: "Mia 的 Project", agent: "agent_notes" },
      { name: "Release Writer", where: "Mia 的 Project", agent: "agent_release_writer" },
      { name: "Triage Bot", where: "客服团队", agent: "agent_triage" },
      { name: "design-review", where: "共享文件夹", icon: FolderIcon },
      { name: "weekly-reports", where: "共享文件夹", icon: FolderIcon },
    ] as Reached[],
  },
}
const more = 7

export default function DeleteImpact() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const [open, setOpen] = React.useState(true)
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      {/* The screen behind the dialog is empty; its heading names it for the page outline. */}
      <h1 className="sr-only">{t.screen}</h1>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        <Trash2Icon />
        {t.trigger}
      </Button>
      <ConfirmDialog
        open={open}
        title={t.title}
        description={t.lead(t.reached.length + more)}
        confirmLabel={t.trigger}
        variant="destructive"
        onClose={() => setOpen(false)}
        onConfirm={() => setOpen(false)}
      >
        <ItemGroup variant="muted" aria-label={t.list}>
          {t.reached.map((r) => (
            <Item key={r.name} size="xs" className="px-2">
              <ItemMedia variant="icon">{"agent" in r ? <AgentAvatar id={r.agent} size={16} /> : <r.icon />}</ItemMedia>
              <ItemContent className="min-w-0 flex-row items-baseline gap-2">
                <ItemTitle className="font-normal text-foreground">{r.name}</ItemTitle>
                <span className="truncate" title={r.where}>
                  {r.where}
                </span>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
        <p>{t.more(more)}</p>
      </ConfirmDialog>
    </main>
  )
}

import * as React from "react"
import { XIcon } from "lucide-react"
import { Badge, Empty, EmptyDescription, EmptyHeader, EmptyTitle, SearchInput, Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

import glossary from "../../content/glossary.json"
import { usePrefs } from "./prefs"

type Term = {
  id: string
  en: string
  zh: string
  context?: string
  notes?: string
  status: string
  pendingId?: string
  forbidden?: { pattern: string; label: string; anywhere?: boolean }[]
}

const terms = glossary.terms as Term[]
const statuses = ["all", "approved", "pending", "proposed"] as const
type Status = (typeof statuses)[number]

const copy = {
  en: {
    search: "Search terms",
    placeholder: "Search in English or Chinese…",
    filter: "Status",
    status: { all: "All", approved: "Approved", pending: "Pending", proposed: "Proposed" } as Record<Status, string>,
    count: (n: number, of: number) => (n === of ? `${of} terms` : `${n} of ${of} terms`),
    not: "Not",
    anywhere: "anywhere",
    emptyTitle: "No term matches",
    emptyBody: "Try the other language, or clear the status filter.",
  },
  zh: {
    search: "搜索术语",
    placeholder: "用英文或中文搜索…",
    filter: "状态",
    status: { all: "全部", approved: "已确定", pending: "待定", proposed: "提议" } as Record<Status, string>,
    count: (n: number, of: number) => (n === of ? `共 ${of} 个术语` : `${of} 个术语中的 ${n} 个`),
    not: "不用",
    anywhere: "任何位置",
    emptyTitle: "没有匹配的术语",
    emptyBody: "试试另一种语言，或清除状态筛选。",
  },
}

const fold = (s: string) => s.toLowerCase().normalize("NFKC")

const cjk = /[\u3400-\u9fff]/

/**
 * A rejected variant's label, split into the Chinese words that are wrong and the English that
 * qualifies them: "对话 / 聊天 for a session" → words 对话, 聊天 and "for a session"; "Plan 模式 /
 * 规划模式" keeps the capitalized Latin word that belongs to the term; "bare 提示 (means hint)" →
 * 提示 and "bare (means hint)".
 */
export function splitForbidden(label: string): { words: string[]; qualifier: string } {
  const paren = label.match(/\s*(\([^)]*\))\s*$/)
  const main = paren ? label.slice(0, paren.index) : label
  const tokens = main.trim().split(/\s+/)
  const first = tokens.findIndex((t) => cjk.test(t))
  if (first < 0) return { words: [label], qualifier: "" }
  let last = tokens.length - 1
  while (!cjk.test(tokens[last])) last--
  const start = first > 0 && /^[A-Z][A-Za-z]*$/.test(tokens[first - 1]) ? first - 1 : first
  const words = tokens
    .slice(start, last + 1)
    .join(" ")
    .split(/\s*\/\s*/)
    .filter(Boolean)
  const qualifier = [...tokens.slice(0, start), ...tokens.slice(last + 1), paren?.[1] ?? ""].filter(Boolean).join(" ")
  return { words, qualifier }
}

/**
 * The Terminology page's list, from content/glossary.json: each term's English and Chinese, the
 * Chinese variants the copy check rejects (struck through; the English that qualifies them stays
 * plain, and the Chinese page leaves it out), and a badge on a term that is not approved yet. What
 * a term means and the notes behind it are in the page's `.md`. A search box matches either
 * language and the rejected variants; the status filter narrows to approved, pending or proposed.
 */
export function Glossary() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [query, setQuery] = React.useState("")
  const [status, setStatus] = React.useState<Status>("all")
  const q = fold(query.trim())
  const shown = terms.filter(
    (term) =>
      (status === "all" || term.status === status) &&
      (!q || fold([term.en, term.zh, ...(term.forbidden ?? []).map((f) => f.label)].join(" ")).includes(q))
  )
  return (
    <div className="my-6 flex flex-col gap-4" data-glossary>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          aria-label={t.search}
          placeholder={t.placeholder}
          value={query}
          onValueChange={setQuery}
          className="sm:max-w-72"
        />
        <Segmented value={status} onValueChange={(v) => setStatus(v as Status)} aria-label={t.filter} size="sm">
          {statuses.map((s) => (
            <SegmentedItem key={s} value={s}>
              {t.status[s]}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <p className="text-muted-foreground text-sm" role="status" aria-live="polite">
        {t.count(shown.length, terms.length)}
      </p>
      {shown.length ? (
        <ul className="border-t">
          {shown.map((term) => (
            <li key={term.id} id={`term-${term.id}`} className="grid gap-x-6 gap-y-1.5 border-b py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-col">
                <span lang="en" className="font-medium wrap-break-word">
                  {term.en}
                </span>
                <span lang="zh-CN" className="text-base font-medium wrap-break-word">
                  {term.zh}
                </span>
                {term.status !== "approved" ? (
                  <Badge variant="secondary" className="mt-1.5">
                    {t.status[term.status as Status] ?? term.status}
                    {term.pendingId ? ` ${term.pendingId}` : ""}
                  </Badge>
                ) : null}
              </div>
              {term.forbidden?.length ? (
                <div className="flex min-w-0 flex-col gap-1 text-sm leading-relaxed sm:pt-0.5">
                  <span className="text-muted-foreground">{t.not}</span>
                  <ul className="flex flex-col gap-1">
                    {term.forbidden.map((f) => {
                      const { words, qualifier } = splitForbidden(f.label)
                      return (
                        <li key={f.label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          {words.map((w) => (
                            <span key={w} className="inline-flex items-baseline gap-1">
                              <XIcon aria-hidden className="text-destructive size-3.5 shrink-0 translate-y-0.5" />
                              <del lang="zh-CN" className="decoration-1">
                                {w}
                              </del>
                            </span>
                          ))}
                          {qualifier && lang === "en" ? (
                            <span lang="en" className="text-muted-foreground">
                              {qualifier}
                            </span>
                          ) : null}
                          {f.anywhere ? <span className="text-muted-foreground">({t.anywhere})</span> : null}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t.emptyTitle}</EmptyTitle>
            <EmptyDescription>{t.emptyBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  )
}

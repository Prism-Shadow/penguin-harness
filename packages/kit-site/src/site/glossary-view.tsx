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

/**
 * The Terminology page's table, from content/glossary.json: each term's English and Chinese, what
 * it means, the Chinese variants the checker rejects, and its status. A search box matches either
 * language, the context, the notes and the rejected variants; the status filter narrows to approved,
 * pending (a ruling the user has not made) or proposed terms.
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
      (!q || fold([term.en, term.zh, term.context, term.notes, ...(term.forbidden ?? []).map((f) => f.label)].join(" ")).includes(q))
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
            <li key={term.id} id={`term-${term.id}`} className="grid gap-x-6 gap-y-1 border-b py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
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
              <div className="flex min-w-0 flex-col gap-1.5 text-sm leading-relaxed">
                {term.context ? (
                  <p lang="en" className="text-muted-foreground">
                    {term.context}
                  </p>
                ) : null}
                {term.forbidden?.length ? (
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-muted-foreground">{t.not}</span>
                    {term.forbidden.map((f) => (
                      <span key={f.label} className="inline-flex items-baseline gap-1">
                        <XIcon aria-hidden className="text-destructive size-3.5 shrink-0 translate-y-0.5" />
                        <span lang="zh-CN" className="line-through decoration-1">
                          {f.label}
                        </span>
                        {f.anywhere ? <span className="text-muted-foreground">({t.anywhere})</span> : null}
                      </span>
                    ))}
                  </p>
                ) : null}
                {term.notes ? <p lang="en">{term.notes}</p> : null}
              </div>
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

/** The Chinese typography rules of the glossary, each with what checks it. */
export function GlossaryTypography() {
  return (
    <ul className="my-4 border-t" data-glossary-typography>
      {glossary.typography.map((r) => (
        <li key={r.id} lang="en" className="border-b py-3 text-[15px]">
          {r.rule}
          <span className="text-muted-foreground mt-1 block text-sm">{r.check}</span>
        </li>
      ))}
    </ul>
  )
}

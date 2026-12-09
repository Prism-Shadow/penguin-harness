import * as React from "react"
import { Badge, Empty, EmptyDescription, EmptyHeader, EmptyTitle, SearchInput } from "@prismshadow/penguin-kit"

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
type Status = "approved" | "pending" | "proposed"

const copy = {
  en: {
    search: "Search terms",
    placeholder: "Search in English or Chinese…",
    status: { approved: "Approved", pending: "Pending", proposed: "Proposed" } as Record<Status, string>,
    count: (n: number, of: number) => (n === of ? `${of} terms` : `${n} of ${of} terms`),
    term: "Term",
    not: "Don't use",
    emptyTitle: "No term matches",
    emptyBody: "Try the other language.",
  },
  zh: {
    search: "搜索术语",
    placeholder: "用英文或中文搜索…",
    status: { approved: "已确定", pending: "待定", proposed: "提议" } as Record<Status, string>,
    count: (n: number, of: number) => (n === of ? `共 ${of} 个术语` : `${of} 个术语中的 ${n} 个`),
    term: "术语",
    not: "不要用",
    emptyTitle: "没有匹配的术语",
    emptyBody: "试试另一种语言。",
  },
}

const fold = (s: string) => s.toLowerCase().normalize("NFKC")

const cjk = /[\u3400-\u9fff]/

/**
 * The condition on a rejected variant, in Chinese, for the labels that carry one in English
 * (glossary.json keeps the English, which the checker and the `.md` use). Keyed by the full label.
 */
const zhQualifier: Record<string, string> = {
  "对话 / 聊天 for a session": "指会话时",
  "代理 for an agent (代理 is also “proxy”)": "指 Agent 时（「代理」也指网络代理）",
  "审批 on a button": "用在按钮上时",
  "上下文长度 (only for a model's context length)": "只在指模型的上下文长度时可用",
  "令牌 (auth tokens only)": "「令牌」只用于访问令牌",
  "令牌 for a design token (auth tokens only)": "指设计 Token 时（「令牌」只用于访问令牌）",
  "bare 提示 (means hint)": "单独使用时（「提示」指操作提示）",
  "执行 for a run (allowed when the English says execute, or the object is a command or action)":
    "英文是 execute，或对象是命令时可用",
  "计划 / 方案 for a billing plan": "指套餐时",
  "快照 for a checkpoint": "指检查点时",
  "设备 for a machine": "指机器时",
  "程序坞 (the macOS Dock)": "指 macOS 的 Dock",
}

/**
 * The English note for the labels whose glossary wording reads poorly on the page: an allowed use is
 * stated plainly, not as a parenthesis after a struck word.
 */
const enQualifier: Record<string, string> = {
  "代理 for an agent (代理 is also “proxy”)": "(also means “proxy”)",
  "上下文长度 (only for a model's context length)": "except for a model’s context length",
  "程序坞 (the macOS Dock)": "程序坞 is the macOS Dock",
  "令牌 (auth tokens only)": "(only for access tokens)",
  "执行 for a run (allowed when the English says execute, or the object is a command or action)":
    "unless the English says execute or the object is a command",
}

/** "allow-all / read-only / deny-all": each name stays whole, and a line breaks only after a slash. */
function Names({ value }: { value: string }) {
  const parts = value.split(" / ")
  return parts.map((part, i) => (
    <React.Fragment key={part}>
      {i ? " " : null}
      <span className="whitespace-nowrap">{i < parts.length - 1 ? `${part} /` : part}</span>
    </React.Fragment>
  ))
}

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
 * Chinese variants the copy check rejects (struck through and muted under one "Don't use" header;
 * the condition that qualifies them stays plain, in the page's language), and a badge on a term that is not approved yet. What
 * a term means and the notes behind it are in the page's `.md`. A search box matches either
 * language and the rejected variants.
 */
export function Glossary() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [query, setQuery] = React.useState("")
  const q = fold(query.trim())
  const shown = terms.filter(
    (term) =>
      !q || fold([term.en, term.zh, ...(term.forbidden ?? []).map((f) => f.label)].join(" ")).includes(q)
  )
  return (
    <div className="my-6 flex flex-col gap-4" data-glossary>
      <SearchInput aria-label={t.search} placeholder={t.placeholder} value={query} onValueChange={setQuery} className="sm:max-w-72" />
      <p className="text-muted-foreground text-sm" role="status" aria-live="polite">
        {t.count(shown.length, terms.length)}
      </p>
      {shown.length ? (
        <ul className="border-t">
          <li aria-hidden className="text-muted-foreground hidden gap-x-6 border-b py-2 text-xs font-medium sm:grid sm:grid-cols-[14rem_minmax(0,1fr)]">
            <span>{t.term}</span>
            <span>{t.not}</span>
          </li>
          {shown.map((term) => (
            <li
              key={term.id}
              id={`term-${term.id}`}
              className="grid items-baseline gap-x-6 gap-y-0.5 border-b py-2 text-sm sm:grid-cols-[14rem_minmax(0,1fr)]"
            >
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                <span lang="en" className="font-medium wrap-break-word">
                  <Names value={term.en} />
                </span>
                <span lang="zh-CN" className="font-medium wrap-break-word">
                  <Names value={term.zh} />
                </span>
                {term.status !== "approved" ? (
                  <Badge variant="secondary">
                    {t.status[term.status as Status] ?? term.status}
                    {term.pendingId ? ` ${term.pendingId}` : ""}
                  </Badge>
                ) : null}
              </div>
              {term.forbidden?.length ? (
                <div className="min-w-0 leading-relaxed">
                  <span className="sr-only">{t.not}</span>
                  <ul className="flex flex-wrap gap-x-2 gap-y-0.5">
                    {term.forbidden.map((f) => {
                      const split = splitForbidden(f.label)
                      const { words } = split
                      const qualifier = lang === "zh" ? (zhQualifier[f.label] ?? "") : (enQualifier[f.label] ?? split.qualifier)
                      return (
                        // Inline, so a long note wraps on after the struck words rather than under them.
                        <li key={f.label}>
                          {words.map((w) => (
                            <del key={w} lang="zh-CN" className="text-muted-foreground me-2 decoration-1 last:me-0">
                              {w}
                            </del>
                          ))}
                          {qualifier ? <span lang={lang === "zh" ? "zh-CN" : "en"}>{qualifier}</span> : null}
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

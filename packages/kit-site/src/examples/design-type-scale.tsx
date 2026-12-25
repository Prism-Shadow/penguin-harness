"use client"

import { cn } from "@prismshadow/penguin-kit"

const roles = [
  { label: "Display", spec: "36–48px, semibold", className: "text-4xl font-semibold tracking-tight", sample: "Agents at work" },
  { label: "Title", spec: "20–30px, semibold", className: "text-2xl font-semibold tracking-tight", sample: "Chats" },
  { label: "Card heading", spec: "16px, medium", className: "text-base font-medium", sample: "Approval needed" },
  { label: "Body", spec: "15–16px, regular", className: "text-15 leading-relaxed", sample: "The agent wants to run the migration." },
  { label: "UI", spec: "14px, regular or medium", className: "text-sm", sample: "Allow once" },
  { label: "Dense UI", spec: "13px, regular or medium", className: "text-13", sample: "Nightly dependency audit" },
  { label: "Caption", spec: "12px, regular", className: "text-xs text-muted-foreground", sample: "Updated 2 min ago" },
  { label: "Code", spec: "12.5–13px, regular", className: "font-mono text-13", sample: "pnpm test --filter kit" },
]

const other = { label: "Chinese", sample: "Agent 想运行这次迁移，需要你批准。" }

/** Each role over its sample on a phone, beside it from 640px; a sample wraps, never truncates. */
export function DesignTypeScale() {
  return (
    <dl className="grid w-full max-w-xl grid-cols-1 items-baseline gap-x-6 gap-y-1 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-y-4">
      {roles.map((r, i) => (
        <div key={r.label} className="contents">
          <dt className={cn("text-muted-foreground text-xs sm:mt-0", i > 0 && "mt-3")}>
            {r.label}
            <span className="ms-2 tabular-nums sm:ms-0 sm:block">{r.spec}</span>
          </dt>
          <dd className={`min-w-0 wrap-break-word ${r.className}`}>{r.sample}</dd>
        </div>
      ))}
      {/* The other script: Chinese on the English page; the Chinese page's copy swaps it for English. */}
      <div className="contents">
        <dt className="text-muted-foreground mt-3 text-xs sm:mt-0">
          {other.label}
          <span className="ms-2 tabular-nums sm:ms-0 sm:block">15–16px, regular</span>
        </dt>
        <dd lang={/[\u4e00-\u9fff]/.test(other.sample) ? "zh-CN" : "en"} className="min-w-0 text-15 leading-relaxed wrap-break-word">
          {other.sample}
        </dd>
      </div>
    </dl>
  )
}

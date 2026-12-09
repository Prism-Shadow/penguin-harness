"use client"

const roles = [
  { label: "Display", spec: "36–48 / 600", className: "text-4xl font-semibold tracking-tight", sample: "Agents at work" },
  { label: "Title", spec: "20–30 / 600", className: "text-2xl font-semibold tracking-tight", sample: "Sessions" },
  { label: "Card heading", spec: "16 / 500", className: "text-base font-medium", sample: "Approval needed" },
  { label: "Body", spec: "15–16 / 400", className: "text-[15px] leading-relaxed", sample: "The agent wants to run the migration." },
  { label: "UI", spec: "14 / 400, 500", className: "text-sm", sample: "Allow once" },
  { label: "Dense UI", spec: "13 / 400, 500", className: "text-[13px]", sample: "Nightly dependency audit" },
  { label: "Caption", spec: "12 / 400", className: "text-xs text-muted-foreground", sample: "Updated 2 min ago" },
  { label: "Code", spec: "12.5–13 / 400", className: "font-mono text-[13px]", sample: "pnpm test --filter kit" },
]

const other = { label: "Chinese", sample: "Agent 想运行这次迁移，需要你批准。" }

/** Each role over its sample on a phone, beside it from 640px; a sample wraps, never truncates. */
export function DesignTypeScale() {
  return (
    <dl className="grid w-full max-w-xl grid-cols-1 items-baseline gap-x-6 gap-y-1 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-y-4 [&>div:first-child>dt]:mt-0">
      {roles.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-muted-foreground mt-3 text-xs sm:mt-0">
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
          <span className="ms-2 tabular-nums sm:ms-0 sm:block">15–16 / 400</span>
        </dt>
        <dd lang={/[\u4e00-\u9fff]/.test(other.sample) ? "zh-CN" : "en"} className="min-w-0 text-[15px] leading-relaxed wrap-break-word">
          {other.sample}
        </dd>
      </div>
    </dl>
  )
}

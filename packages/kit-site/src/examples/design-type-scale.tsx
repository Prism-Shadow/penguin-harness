"use client"

const roles = [
  { role: "Display", spec: "36–48 / 600", className: "text-4xl font-semibold tracking-tight", sample: "Agents at work" },
  { role: "Title", spec: "20–30 / 600", className: "text-2xl font-semibold tracking-tight", sample: "Sessions" },
  { role: "Card heading", spec: "16 / 500", className: "text-base font-medium", sample: "Approval needed" },
  { role: "Body", spec: "15–16 / 400", className: "text-[15px] leading-relaxed", sample: "The agent wants to run the migration." },
  { role: "UI", spec: "14 / 400, 500", className: "text-sm", sample: "Allow once" },
  { role: "Dense UI", spec: "13 / 400, 500", className: "text-[13px]", sample: "Nightly dependency audit" },
  { role: "Caption", spec: "12 / 400", className: "text-xs text-muted-foreground", sample: "Updated 2 min ago" },
  { role: "Code", spec: "12.5–13 / 400", className: "font-mono text-[13px]", sample: "pnpm test --filter kit" },
]

export function DesignTypeScale() {
  return (
    <dl className="grid w-full max-w-xl grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-x-6 gap-y-4">
      {roles.map((r) => (
        <div key={r.role} className="contents">
          <dt className="text-muted-foreground text-xs">
            {r.role}
            <span className="block tabular-nums">{r.spec}</span>
          </dt>
          <dd className={`min-w-0 truncate ${r.className}`}>{r.sample}</dd>
        </div>
      ))}
    </dl>
  )
}

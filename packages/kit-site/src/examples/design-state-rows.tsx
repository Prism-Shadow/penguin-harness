"use client"

import { CreditCardIcon, MessageSquareIcon, MousePointer2Icon, ServerIcon, ShieldCheckIcon } from "lucide-react"

const rows = [
  { icon: ShieldCheckIcon, label: "Approvals", state: "Hover", className: "bg-accent", pointer: true },
  { icon: MessageSquareIcon, label: "Sessions", state: "Rest", className: "" },
  { icon: ServerIcon, label: "Machines", state: "Selected: fill + medium weight", className: "bg-accent font-medium" },
  { icon: CreditCardIcon, label: "Billing", state: "Disabled", className: "opacity-50", disabled: true },
]

/** A navigation list drawn in each state at rest: hover is one fill step, selected adds medium weight. */
export function DesignStateRows() {
  return (
    <ul className="flex w-full max-w-sm flex-col gap-1">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(8rem,1fr)_minmax(0,11rem)] items-center gap-4">
          <span
            aria-disabled={"disabled" in r || undefined}
            className={`flex h-8 items-center gap-2 rounded-md px-2 text-sm [&_svg]:size-4 [&_svg]:shrink-0 ${r.className}`}
          >
            <r.icon aria-hidden />
            {r.label}
            {"pointer" in r ? <MousePointer2Icon aria-hidden className="text-foreground ms-auto -mb-3 fill-current" /> : null}
          </span>
          <span className="text-muted-foreground text-xs text-pretty">{r.state}</span>
        </li>
      ))}
    </ul>
  )
}

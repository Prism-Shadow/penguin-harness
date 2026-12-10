"use client"

// Kubai, as in PenguinHarness's sidebar: destinations in colour through NavIcon, the pointer in line.
import { CreditCardIcon, MessageCircleIcon, ServerIcon, ShieldCheckIcon } from "kubai-icons-react"
import { CursorIcon } from "kubai-icons-react/line"

import { NavIcon } from "../site/nav-icon"

const rows = [
  { icon: ShieldCheckIcon, label: "Approvals", state: "Hover", className: "bg-accent", pointer: true },
  { icon: MessageCircleIcon, label: "Sessions", state: "Rest", className: "" },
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
            className={`flex h-8 items-center gap-2 rounded-md px-2 text-sm ${r.className}`}
          >
            <NavIcon icon={r.icon} aria-hidden />
            {r.label}
            {"pointer" in r ? <span className="text-foreground ms-auto -mb-3 flex"><NavIcon icon={CursorIcon} aria-hidden /></span> : null}
          </span>
          <span className="text-muted-foreground text-xs text-pretty">{r.state}</span>
        </li>
      ))}
    </ul>
  )
}

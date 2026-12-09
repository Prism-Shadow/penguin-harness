"use client"

const scale: { token: string; px: number; shape?: string; use: string }[] = [
  { token: "radius-sm", px: 6, use: "Kbd, inline code" },
  { token: "radius-md", px: 8, use: "Small controls, menu items" },
  { token: "radius-lg", px: 10, use: "Controls, popovers" },
  { token: "radius-xl", px: 14, use: "Cards, dialogs" },
  { token: "radius-2xl", px: 18, use: "Toasts, code" },
  { token: "full", px: 999, shape: "Pill", use: "Badges, conversation chips" },
]

export function DesignShapeRadius() {
  return (
    <div className="grid w-full max-w-xl grid-cols-2 gap-4 sm:grid-cols-3">
      {scale.map((s) => (
        <figure key={s.token} className="flex flex-col gap-2">
          <div className="bg-muted h-16 border" style={{ borderRadius: s.px }} />
          <figcaption className="text-xs">
            <code className="font-mono">{s.token}</code> <span className="text-muted-foreground tabular-nums">{s.shape ?? `${s.px}px`}</span>
            <span className="text-muted-foreground block break-keep">{s.use}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  )
}

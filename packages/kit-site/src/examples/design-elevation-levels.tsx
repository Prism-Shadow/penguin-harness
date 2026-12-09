"use client"

const levels = [
  { level: "0", className: "", use: "Canvas, fields" },
  { level: "1", className: "bg-card ring-1 ring-foreground/10", use: "Card" },
  { level: "2", className: "bg-card shadow-sm", use: "Active tab, switch thumb" },
  { level: "3", className: "bg-popover shadow-md ring-1 ring-foreground/10", use: "Popover, menu" },
  { level: "4", className: "bg-popover shadow-lg", use: "Sheet, toast" },
]

export function DesignElevationLevels() {
  return (
    <div className="grid w-full max-w-xl grid-cols-2 gap-6 sm:grid-cols-5 sm:gap-4">
      {levels.map((l) => (
        <figure key={l.level} className="flex flex-col gap-2">
          <div className={`flex h-16 items-center justify-center rounded-xl text-sm font-medium ${l.level === "0" ? "border border-dashed" : l.className}`}>{l.level}</div>
          <figcaption className="text-muted-foreground text-xs">{l.use}</figcaption>
        </figure>
      ))}
    </div>
  )
}

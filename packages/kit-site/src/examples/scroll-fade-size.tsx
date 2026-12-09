const sessions = [
  "Refactor settings forms",
  "Fix flaky e2e test",
  "Upgrade Base UI",
  "Write release notes",
  "Migrate the docs site",
  "Add retry to the export worker",
  "Review the auth middleware",
  "Speed up the CI cache",
]

export function ScrollFadeSize() {
  return (
    <div className="mx-auto flex w-full max-w-xs flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl border">
          <div className="h-48 scroll-fade scrollbar-none overflow-y-auto scroll-fade-4">
            <ScrollFadeSizeItems />
          </div>
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-4
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl border">
          <div className="h-48 scroll-fade scrollbar-none overflow-y-auto scroll-fade-24">
            <ScrollFadeSizeItems />
          </div>
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-24
        </p>
      </div>
    </div>
  )
}

function ScrollFadeSizeItems() {
  return (
    <div className="flex flex-col gap-1.5 p-1.5">
      {sessions.map((session) => (
        <div key={session} className="rounded-lg bg-muted px-3 py-2.5 text-sm">
          {session}
        </div>
      ))}
    </div>
  )
}

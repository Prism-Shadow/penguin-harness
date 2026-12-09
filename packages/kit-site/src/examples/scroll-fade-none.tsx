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

export function ScrollFadeNone() {
  return (
    <div className="mx-auto flex max-w-xs min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl border">
          <div className="h-48 scroll-fade scrollbar-none overflow-y-auto">
            <ScrollFadeNoneItems />
          </div>
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl border">
          <div className="h-48 scroll-fade scrollbar-none overflow-y-auto scroll-fade-none">
            <ScrollFadeNoneItems />
          </div>
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade scroll-fade-none
        </p>
      </div>
    </div>
  )
}

function ScrollFadeNoneItems() {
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

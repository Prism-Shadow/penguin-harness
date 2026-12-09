const sessions = [
  "Refactor settings forms",
  "Fix flaky e2e test",
  "Upgrade Base UI",
  "Write release notes",
  "Migrate the docs site",
  "Add retry to the export worker",
  "Review the auth middleware",
  "Speed up the CI cache",
  "Bump TypeScript to 6.0",
  "Clean up unused icons",
  "Translate the onboarding",
  "Profile the session list",
]

export function ScrollFadeDemo() {
  return (
    <div className="mx-auto w-full max-w-xs overflow-hidden rounded-2xl border">
      <div className="h-72 scroll-fade scrollbar-none overflow-y-auto">
        <div className="flex flex-col gap-1.5 p-1.5">
          {sessions.map((session) => (
            <div
              key={session}
              className="rounded-lg bg-muted px-3 py-2.5 text-sm"
            >
              {session}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

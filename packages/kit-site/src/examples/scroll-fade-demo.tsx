const sessions = [
  "Migrate settings forms to Field",
  "Fix flaky e2e in session list",
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Draft release notes for 0.3",
  "Audit theme-pack importer",
  "Release checklist for 0.3",
  "Draft the blog post on prompt caching",
  "Nightly dependency audit",
  "Bump Base UI to 1.6",
  "Answer the Telegram question about proxies",
  "Translate the docs landing page",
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

// The newest sessions first, as in demo-data's sessionList (the Windows installer one is too long a title here).
const sessions = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
]

export function ScrollFadeOverflow() {
  return (
    <div className="mx-auto w-full max-w-xs overflow-hidden rounded-2xl border">
      <div className="scroll-fade scrollbar-none overflow-y-auto">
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

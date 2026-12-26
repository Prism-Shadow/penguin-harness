import { Item, ItemTitle } from "@prismshadow/penguin-kit"

// The newest sessions first, as in demo-data's sessionList (the Windows installer one is too long a title here).
const sessions = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
]

export function ScrollFadeOverflow() {
  return (
    <div className="mx-auto w-full max-w-xs">
      <div className="scroll-fade scrollbar-none overflow-y-auto">
        <div className="flex flex-col gap-1.5">
          {sessions.map((session) => (
            <Item key={session} variant="muted" size="sm">
              <ItemTitle>{session}</ItemTitle>
            </Item>
          ))}
        </div>
      </div>
    </div>
  )
}

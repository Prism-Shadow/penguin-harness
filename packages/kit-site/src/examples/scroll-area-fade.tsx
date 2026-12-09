import { ScrollArea } from "@prismshadow/penguin-kit"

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
  "Rename the billing tables",
  "Draft the 0.9 changelog",
  "Triage new issues",
  "Pin the Node version",
]

export function ScrollAreaFade() {
  return (
    <ScrollArea className="h-64 w-56 rounded-xl border *:data-[slot=scroll-area-viewport]:scroll-fade">
      <ul className="flex flex-col p-1.5 text-sm">
        {sessions.map((s) => (
          <li key={s} className="rounded-md px-2.5 py-1.5">
            {s}
          </li>
        ))}
      </ul>
    </ScrollArea>
  )
}

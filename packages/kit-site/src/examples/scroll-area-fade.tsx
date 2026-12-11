import { ScrollArea } from "@prismshadow/penguin-kit"

// Every session, newest first, as in demo-data's sessionList (the Windows installer one is too long a title here).
const sessions = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
  "Release checklist for 0.3",
  "Audit theme-pack importer",
  "Draft the blog post on prompt caching",
  "Nightly dependency audit",
  "Bump Base UI to 1.6",
  "Answer the Telegram question about proxies",
  "Translate the docs landing page",
  "Profile the trace view",
  "Why is the dock blank on Linux?",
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

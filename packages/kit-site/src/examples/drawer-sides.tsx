import {
  Button,
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  Status,
} from "@prismshadow/penguin-kit"

import { sessionDay, sessions, type Session } from "../blocks/demo-data"

// This week's sessions (today and yesterday, Monday), newest first, from the shared demo data.
// Titles are written out so the Chinese page can translate them.
const week = [
  { session: sessions.uploadTest, title: "Fix the flaky upload test" },
  { session: sessions.bumpVite, title: "Bump Vite and fix the build" },
  { session: sessions.fixFlaky, title: "Fix flaky e2e in session list" },
  { session: sessions.migrate, title: "Migrate settings forms to Field" },
  { session: sessions.windowsInstaller, title: "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18" },
  { session: sessions.releaseNotes, title: "Draft release notes for 0.3" },
  { session: sessions.releaseChecklist, title: "Release checklist for 0.3" },
  { session: sessions.auditImporter, title: "Audit theme-pack importer" },
  { session: sessions.blogCaching, title: "Draft the blog post on prompt caching" },
  { session: sessions.dependencyAudit, title: "Nightly dependency audit" },
  { session: sessions.bumpBaseUi, title: "Bump Base UI to 1.6" },
  { session: sessions.telegramProxies, title: "Answer the Telegram question about proxies" },
].filter(({ session }) => sessionDay(session) !== "earlier")

const running = week.filter(({ session }) => session.status === "running").length

const status = {
  running: { value: "running", label: "Running" },
  waiting: { value: "pending", label: "Waiting for approval" },
  done: { value: "success", label: "Done" },
  failed: { value: "error", label: "Failed" },
} as const satisfies Record<Session["status"], { value: string; label: string }>

export function DrawerWithSides() {
  return (
    <Drawer swipeDirection="left">
      <DrawerTrigger render={<Button variant="secondary" />}>
        Sessions
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Sessions</DrawerTitle>
          <DrawerDescription>{`${week.length} this week, ${running} running now.`}</DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          <ul className="divide-y text-sm">
            {week.map(({ session, title }) => (
              <li key={session.id} className="flex flex-col gap-1 py-2.5">
                <span className="line-clamp-2 font-medium">{title}</span>
                <Status status={status[session.status].value}>
                  {status[session.status].label}
                </Status>
              </li>
            ))}
          </ul>
        </DrawerBody>
        <DrawerFooter>
          <DrawerClose render={<Button />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}

import {
  ChevronRightIcon,
  FilePenIcon,
  FilePlusIcon,
  GitCommitHorizontalIcon,
} from "lucide-react"

import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "@prismshadow/penguin-kit"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { fixFlakyCommit, sessions } from "../blocks/demo-data"

// The commit the flaky-e2e session made: its spec and sidebar changes, with their line counts.
const [, spec, sidebar] = sessions.fixFlaky.files!

const files = [
  {
    ...spec,
    created: false,
    diff: `@@ -40,7 +40,16 @@ test("keeps the selection after a refresh", async ({ page }) => {
   await page.goto("/sessions")
   await page.getByRole("link", { name: "Fix flaky e2e in session list" }).click()
   await page.reload()
-  await page.waitForTimeout(500)
-  const selected = page.locator("[aria-current=page]")
-  await expect(selected).toHaveText("Fix flaky e2e in session list")
+  // The list loads after the page: wait for its rows, not a fixed delay.
+  const list = page.getByRole("list", { name: "Sessions" })
+  await expect(list.getByRole("listitem")).not.toHaveCount(0)
+
+  const selected = list.locator("[aria-current=page]")
+  await expect(selected).toHaveText(
+    "Fix flaky e2e in session list",
+    { timeout: 10_000 },
+  )
+
+  // The refresh must not move the selection to the newest session.
+  await expect(list.getByRole("listitem").first()).not.toHaveAttribute("aria-current", "page")
 })`,
  },
  {
    ...sidebar,
    created: false,
    diff: `@@ -88,7 +88,8 @@ function SidebarMenuButton({
   return (
     <Comp
       data-slot="sidebar-menu-button"
-      data-active={isActive}
+      data-active={isActive || undefined}
+      aria-current={isActive ? "page" : undefined}
       className={cn(sidebarMenuButtonVariants({ variant, size }), className)}
       {...props}
     />`,
  },
]

function DiffLines({ diff }: { diff: string }) {
  return diff.split("\n").map((line, index) => {
    if (line.startsWith("@@")) {
      return (
        <CodeBlockLine key={index} className="text-muted-foreground">
          {line}
        </CodeBlockLine>
      )
    }

    return (
      <CodeBlockLine
        key={index}
        variant={
          line.startsWith("+")
            ? "added"
            : line.startsWith("-")
              ? "removed"
              : "default"
        }
      >
        {line.slice(1)}
      </CodeBlockLine>
    )
  })
}

export function TraceCommit() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <GitCommitHorizontalIcon />
            </TraceIcon>
            <TraceTitle>
              Committed <code className="font-mono">{fixFlakyCommit.hash}</code>
              {": Wait for the session list before checking the selection"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {files.map((file) => (
              <Sheet key={file.path}>
                <SheetTrigger>
                  <TraceLine>
                    <TraceIcon>
                      {file.created ? <FilePlusIcon /> : <FilePenIcon />}
                    </TraceIcon>
                    <TraceTitle>
                      {file.created ? "Added" : "Edited"}{" "}
                      <code className="font-mono">{file.path}</code>
                    </TraceTitle>
                    <TraceDescription className="font-mono">
                      +{file.added} −{file.removed}
                    </TraceDescription>
                    <TraceIcon>
                      <ChevronRightIcon />
                    </TraceIcon>
                  </TraceLine>
                </SheetTrigger>
                <SheetContent>
                  <SheetHeader>
                    <SheetTitle className="font-mono">{file.path}</SheetTitle>
                    <SheetDescription>
                      {`${file.added} additions, ${file.removed} deletions`}
                    </SheetDescription>
                  </SheetHeader>
                  <CodeBlock className="mx-6 mb-6 w-auto">
                    <CodeBlockContent>
                      <DiffLines diff={file.diff} />
                    </CodeBlockContent>
                  </CodeBlock>
                </SheetContent>
              </Sheet>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

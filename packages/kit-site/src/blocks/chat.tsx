import * as React from "react"
import { ArrowUpIcon, FileCodeIcon, PaperclipIcon, PlusIcon, SearchIcon, TerminalIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  CodeBlock,
  CodeBlockContent,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  Diff,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
  Markdown,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Spinner,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A session screen: the session list, a conversation with tool calls, and the composer",
    zh: "会话界面：会话列表、带工具调用的对话和输入框",
  },
  category: "chat",
  featured: true,
  height: 760,
  replaces: "PenguinHarness session list and chat screen",
}

const today = [
  { title: "Fix the flaky upload test", meta: "Opus · now", running: true, active: true },
  { title: "Migrate settings forms to Field", meta: "Sonnet · 12m" },
  { title: "Draft release notes for 0.3", meta: "Haiku · 1h" },
]

const earlier = [
  { title: "Audit theme-pack importer", meta: "Opus · Mon" },
  { title: "Bump Base UI to 1.6", meta: "Sonnet · Sun" },
  { title: "Why is the dock blank on Linux?", meta: "Opus · Jun 2" },
]

const models = [
  { label: "Claude Opus", value: "opus" },
  { label: "Claude Sonnet", value: "sonnet" },
  { label: "Claude Haiku", value: "haiku" },
]

const before = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await page.waitForTimeout(500)
  expect(await upload.count()).toBe(1)
})`

const after = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await expect(page.getByRole("status")).toHaveText("Uploaded")
  expect(await upload.count()).toBe(1)
})`

function SessionList({ label, items }: { label: string; items: { title: string; meta: string; running?: boolean; active?: boolean }[] }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((s) => (
            <SidebarMenuItem key={s.title}>
              <SidebarMenuButton isActive={s.active} className="h-auto items-start py-2">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate">{s.title}</span>
                  <span className="text-muted-foreground truncate text-xs">{s.meta}</span>
                </div>
                {s.running ? <Spinner className="mt-0.5" aria-label="Running" /> : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function Composer() {
  const [text, setText] = React.useState("")
  return (
    <form className="mx-auto w-full max-w-3xl" onSubmit={(e) => e.preventDefault()}>
      <InputGroup>
        <InputGroupTextarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask for a follow-up change..."
          aria-label="Message"
          className="p-3"
        />
        <InputGroupAddon align="block-end">
          <InputGroupButton size="icon-sm" variant="outline" className="rounded-full" aria-label="Attach files">
            <PaperclipIcon />
          </InputGroupButton>
          <Select items={models} defaultValue="opus">
            <SelectTrigger size="sm" className="ml-auto w-36" aria-label="Model">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <InputGroupButton type="submit" size="icon-sm" variant="default" className="rounded-full" disabled={!text.trim()} aria-label="Send">
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

export default function ChatBlock() {
  return (
    <SidebarProvider className="h-svh min-h-0">
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1">
            <img src="/penguin-logo.svg" alt="" className="size-5 rounded-[5px]" />
            <span className="font-heading text-sm font-semibold">PenguinHarness</span>
          </div>
          <Button variant="outline" className="justify-start">
            <PlusIcon />
            New session
          </Button>
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder="Search sessions" aria-label="Search sessions" />
          </InputGroup>
        </SidebarHeader>
        <SidebarContent>
          <SessionList label="Today" items={today} />
          <SessionList label="Earlier" items={earlier} />
        </SidebarContent>
      </Sidebar>
      <SidebarInset className="min-h-0">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
          <div className="grid min-w-0">
            <h1 className="truncate text-sm font-medium">Fix the flaky upload test</h1>
            <p className="text-muted-foreground truncate text-xs">penguin-harness · This Mac</p>
          </div>
        </header>
        <MessageScrollerProvider>
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-6">
                <MessageScrollerItem>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>The upload e2e test fails about one run in five. Find out why and fix it.</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Message>
                    <MessageContent className="gap-4 text-sm">
                      <Trace>
                        <TraceLine>
                          <TraceIcon>
                            <FileCodeIcon />
                          </TraceIcon>
                          <TraceTitle>Read e2e/upload.spec.ts</TraceTitle>
                        </TraceLine>
                        <TraceCollapsible>
                          <TraceCollapsibleTrigger>
                            <TraceLine>
                              <TraceIcon>
                                <TerminalIcon />
                              </TraceIcon>
                              <TraceTitle>Ran pnpm test:e2e upload --repeat-each 10</TraceTitle>
                            </TraceLine>
                          </TraceCollapsibleTrigger>
                          <TraceCollapsibleContent>
                            <CodeBlock size="sm">
                              <CodeBlockContent wrap>{"8 passed, 2 failed\nTimeout: expected 1 upload, found 0"}</CodeBlockContent>
                            </CodeBlock>
                          </TraceCollapsibleContent>
                        </TraceCollapsible>
                      </Trace>
                      <Markdown size="sm">
                        {"The test waits a fixed 500 ms for the upload to finish, and on a slow run the upload takes longer. I replaced the `waitForTimeout` with an assertion on the status message, which retries until it appears."}
                      </Markdown>
                      <Diff before={before} after={after} language="ts">
                        <DiffHeader>
                          <DiffTitle>e2e/upload.spec.ts</DiffTitle>
                          <DiffStat />
                        </DiffHeader>
                        <DiffContent />
                      </Diff>
                      <Markdown size="sm">{"Ten runs in a row now pass. Want me to look for other fixed waits in the suite?"}</Markdown>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>Yes, fix any you find.</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Marker role="status">
                    <MarkerIcon>
                      <Spinner />
                    </MarkerIcon>
                    <MarkerContent className="shimmer">Searching e2e/ for waitForTimeout</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
        <div className="shrink-0 p-4 pt-0">
          <Composer />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

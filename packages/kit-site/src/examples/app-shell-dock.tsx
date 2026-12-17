"use client"

import * as React from "react"
import { FileDiffIcon, FilePenIcon, TerminalIcon } from "lucide-react"
import {
  FileTextIcon,
  MessageCircleIcon,
} from "kubai-icons-react"
import {
  PanelRightIcon,
  SidebarIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  Bubble,
  BubbleContent,
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  Message,
  MessageContent,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Toggle,
} from "@prismshadow/penguin-kit"

import { sessions, uploadStory } from "../blocks/demo-data"

const files = sessions.uploadTest.files!.map((f) => ({ path: f.path, additions: f.added, deletions: f.removed }))
const { check } = uploadStory

export default function AppShellDockDemo() {
  // On a phone the dock lies over the conversation, so it starts closed there.
  const [open, setOpen] = React.useState(
    () => typeof window === "undefined" || window.matchMedia("(min-width: 38rem)").matches
  )
  return (
    // Collapsed to its rail, so the chat keeps a readable column beside the dock in the 768 frame.
    <SidebarProvider defaultOpen={false}>
      <AppShell>
        <AppShellBody>
          <Sidebar collapsible="icon">
            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Chats" isActive>
                      <NavIcon icon={MessageCircleIcon} />
                      <span>Chats</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Files">
                      <NavIcon icon={FileTextIcon} />
                      <span>Files</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <SidebarInset>
            <AppShellHeader>
              <SidebarTrigger>
                <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
              </SidebarTrigger>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                Fix the flaky upload test
              </span>
              <Toggle size="sm" aria-label="Side panel" pressed={open} onPressedChange={setOpen}>
                <NavIcon icon={PanelRightIcon} />
              </Toggle>
            </AppShellHeader>
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
              <Message align="end">
                <MessageContent>
                  <Bubble align="end" variant="muted">
                    <BubbleContent>Fix the flaky upload test.</BubbleContent>
                  </Bubble>
                </MessageContent>
              </Message>
              <Message>
                <MessageContent className="gap-4 text-sm">
                  <p>
                    {`The test clicked Upload before the file input was attached. It now waits for the input, and ${check.runs} runs in a row pass. Opening a pull request next.`}
                  </p>
                  <Changes>
                    <ChangesHeader>
                      <FileDiffIcon />
                      <ChangesTitle>{files.length} files changed</ChangesTitle>
                      <ChangesAction>
                        <Button variant="ghost" size="xs">
                          Review
                        </Button>
                      </ChangesAction>
                    </ChangesHeader>
                    <ChangesList>
                      {files.map((file) => (
                        <ChangesItem key={file.path}>
                          <ChangesItemIcon>
                            <FilePenIcon />
                          </ChangesItemIcon>
                          <ChangesPath path={file.path} />
                          <ChangesStat additions={file.additions} deletions={file.deletions} />
                        </ChangesItem>
                      ))}
                    </ChangesList>
                  </Changes>
                </MessageContent>
              </Message>
            </div>
          </SidebarInset>
          <Dock side="right" open={open} onOpenChange={setOpen} defaultValue="terminal">
            <DockResizeHandle />
            <DockHeader>
              <DockTabList>
                <DockTab value="terminal">
                  <TerminalIcon />
                  Terminal
                </DockTab>
              </DockTabList>
              <DockActions>
                <DockClose />
              </DockActions>
            </DockHeader>
            <DockContent value="terminal" className="p-3 font-mono text-xs leading-relaxed">
              <pre className="whitespace-pre-wrap">{`$ ${check.command}\n✓ ${check.runs} passed (${check.seconds}s)`}</pre>
            </DockContent>
          </Dock>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}

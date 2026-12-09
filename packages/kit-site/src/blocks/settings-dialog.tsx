import * as React from "react"
import {
  BellIcon,
  BotIcon,
  KeyboardIcon,
  PaletteIcon,
  ServerIcon,
  SettingsIcon,
  ShieldCheckIcon,
} from "lucide-react"

import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A settings dialog: a rail of pages beside a scrolling pane, with the save row held to its bottom.",
    zh: "设置对话框：左侧页面导航，右侧可滚动的设置面板，保存按钮固定在底部。",
  },
  category: "settings",
  featured: true,
  height: 720,
  replaces: "PenguinHarness PagedDialog",
} as const

const pages = [
  { group: "App", items: [
    { id: "general", label: "General", icon: SettingsIcon },
    { id: "appearance", label: "Appearance", icon: PaletteIcon },
    { id: "notifications", label: "Notifications", icon: BellIcon },
    { id: "shortcuts", label: "Shortcuts", icon: KeyboardIcon },
  ] },
  { group: "Agents", items: [
    { id: "models", label: "Models", icon: BotIcon },
    { id: "machines", label: "Machines", icon: ServerIcon },
    { id: "permissions", label: "Permissions", icon: ShieldCheckIcon, count: 2 },
  ] },
]

const languages = [
  { label: "System", value: "system" },
  { label: "English", value: "en" },
  { label: "简体中文", value: "zh" },
]

const models = [
  { label: "Claude Opus 5.5", value: "opus" },
  { label: "Claude Sonnet 5", value: "sonnet" },
  { label: "Claude Haiku 5", value: "haiku" },
]

export default function SettingsDialog() {
  const [page, setPage] = React.useState("general")
  const current = pages.flatMap((g) => g.items).find((p) => p.id === page)!

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      {/* The screen behind the dialog is empty; its heading names it for the page outline. */}
      <h1 className="sr-only">Settings</h1>
      <Dialog defaultOpen>
        <DialogTrigger render={<Button variant="outline" />}>
          <SettingsIcon />
          Open settings
        </DialogTrigger>
        <DialogContent className="flex h-[min(40rem,calc(100svh-2rem))] flex-col gap-0 overflow-hidden p-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-4xl md:flex-row">
          <DialogTitle className="sr-only">Settings</DialogTitle>
          <DialogDescription className="sr-only">Change how PenguinHarness looks and runs agents.</DialogDescription>
          <nav
            aria-label="Settings pages"
            className="bg-sidebar flex shrink-0 gap-1 overflow-x-auto border-b p-2 max-md:pe-12 max-md:[mask-image:linear-gradient(to_left,transparent_2.75rem,black_4.5rem)] md:w-56 md:flex-col md:gap-4 md:overflow-y-auto md:border-r md:border-b-0 md:p-3"
          >
            {pages.map((g) => (
              <div key={g.group} className="flex gap-1 md:flex-col md:gap-px">
                <p className="text-muted-foreground px-2 pb-1 text-xs font-medium max-md:hidden">{g.group}</p>
                {g.items.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-current={p.id === page ? "page" : undefined}
                    onClick={() => setPage(p.id)}
                    className={cn(
                      "relative flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors [&_svg]:size-4",
                      "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
                      p.id === page
                        ? "bg-sidebar-accent text-foreground before:bg-brand font-medium before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full"
                        : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
                    )}
                  >
                    <p.icon />
                    <span className="flex-1">{p.label}</span>
                    {"count" in p ? (
                      <Badge variant="secondary" className="ml-1">
                        {p.count}
                      </Badge>
                    ) : null}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center border-b px-6 pr-14">
              <h2 className="font-heading text-base font-semibold">{current.label}</h2>
            </header>
            <div
              tabIndex={0}
              role="region"
              aria-label={`${current.label} settings`}
              className="scroll-hint-b min-h-0 flex-1 overflow-y-auto px-6 py-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <FieldGroup className="max-w-xl">
                <Field>
                  <FieldLabel htmlFor="settings-name">Workspace name</FieldLabel>
                  <Input id="settings-name" defaultValue="penguin-harness" />
                  <FieldDescription>Shown in the title bar and in notifications.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel>Language</FieldLabel>
                  <Select items={languages} defaultValue="system">
                    <SelectTrigger className="w-56" aria-label="Language">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {languages.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Default model</FieldLabel>
                  <Select items={models} defaultValue="opus">
                    <SelectTrigger className="w-56" aria-label="Default model">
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
                  <FieldDescription>New sessions start on this model. A session can switch later.</FieldDescription>
                </Field>
                <FieldSeparator />
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-enter">Send with Enter</FieldLabel>
                    <FieldDescription>Shift+Enter adds a new line.</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-enter" defaultChecked />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-resume">Resume sessions on launch</FieldLabel>
                    <FieldDescription>Reopen the sessions that were running when the app quit.</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-resume" defaultChecked />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-telemetry">Share crash reports</FieldLabel>
                    <FieldDescription>Stack traces only. Prompts and files never leave this machine.</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-telemetry" />
                </Field>
                <FieldSeparator />
                <Field>
                  <FieldLabel htmlFor="settings-root">Data folder</FieldLabel>
                  <Input id="settings-root" defaultValue="~/Library/Application Support/PenguinHarness" className="font-mono" />
                  <FieldDescription>Sessions, logs and caches live here. Moving it restarts the app.</FieldDescription>
                </Field>
              </FieldGroup>
            </div>
            <DialogFooter className="m-0! shrink-0 flex-row! justify-end! rounded-none border-t px-6! py-3!">
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button>Save changes</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  )
}

import * as React from "react"
import { SettingsIcon } from "lucide-react"
// The page nav is PenguinHarness's own settings sidebar: every page is a destination, so all seven
// draw a Kubai colour icon through NavIcon (DESIGN.md §Iconography). The button that opens the
// dialog keeps Lucide.
import {
  BellIcon,
  BotIcon,
  KeyboardIcon,
  PaletteIcon,
  ServerIcon,
  SettingsIcon as GeneralIcon,
  ShieldCheckIcon,
} from "kubai-icons-react"
import { NavIcon } from "../site/nav-icon"

import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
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
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { sessionModels } from "./demo-data"

export const meta = {
  description: {
    en: "Settings dialog with a fixed save row",
    zh: "保存栏固定的设置对话框",
  },
  category: "settings",
  featured: true,
  height: 720,
  replaces: "PenguinHarness PagedDialog",
} as const

type PageId = "general" | "appearance" | "notifications" | "shortcuts" | "models" | "machines" | "permissions"

// `color` is for a destination NavIcon's accent map does not list yet.
const pages: { group: "app" | "agents"; items: { id: PageId; icon: typeof GeneralIcon; color?: string; count?: number }[] }[] = [
  { group: "app", items: [
    { id: "general", icon: GeneralIcon },
    { id: "appearance", icon: PaletteIcon },
    { id: "notifications", icon: BellIcon },
    { id: "shortcuts", icon: KeyboardIcon, color: "#6366F1" },
  ] },
  { group: "agents", items: [
    { id: "models", icon: BotIcon },
    { id: "machines", icon: ServerIcon },
    { id: "permissions", icon: ShieldCheckIcon, count: 2 },
  ] },
]

const copy = {
  en: {
    title: "Settings",
    open: "Open settings",
    nav: "Settings pages",
    groups: { app: "App", agents: "Agents" },
    pages: {
      general: "General",
      appearance: "Appearance",
      notifications: "Notifications",
      shortcuts: "Shortcuts",
      models: "Models",
      machines: "Machines",
      permissions: "Permissions",
    } as Record<PageId, string>,
    region: (page: string) => `${page} settings`,
    workspace: "Workspace name",
    workspaceHint: "Shown in the title bar and in notifications.",
    language: "Language",
    languages: { system: "System", en: "English", zh: "简体中文" },
    model: "Default model",
    modelHint: "New chats start on this model. A chat can switch later.",
    enter: "Send with Enter",
    enterHint: "Shift+Enter adds a new line.",
    resume: "Reopen chats on launch",
    resumeHint: "When off, they stay paused until you open them.",
    crash: "Share crash reports",
    crashHint: "Stack traces only. Prompts and files never leave this machine.",
    folder: "Data folder",
    folderHint: "Sessions, logs and caches live here. Moving it restarts the app.",
    cancel: "Cancel",
    save: "Save changes",
  },
  zh: {
    title: "设置",
    open: "打开设置",
    nav: "设置页面",
    groups: { app: "应用", agents: "Agent" },
    pages: {
      general: "通用",
      appearance: "外观",
      notifications: "通知",
      shortcuts: "快捷键",
      models: "模型",
      machines: "机器",
      permissions: "权限",
    } as Record<PageId, string>,
    region: (page: string) => `${page}设置`,
    workspace: "工作区名称",
    workspaceHint: "显示在标题栏和通知里。",
    language: "语言",
    languages: { system: "跟随系统", en: "English", zh: "简体中文" },
    model: "默认模型",
    modelHint: "新对话使用这个模型，之后可以在对话里切换。",
    enter: "按 Enter 发送",
    enterHint: "Shift+Enter 换行。",
    resume: "启动时恢复对话",
    resumeHint: "关闭时，这些对话保持暂停，直到你打开它们。",
    crash: "发送崩溃报告",
    crashHint: "只包含调用栈。提示词和文件不会离开本机。",
    folder: "数据文件夹",
    folderHint: "会话、日志和缓存都存放在这里。移动它会重启应用。",
    cancel: "取消",
    save: "保存更改",
  },
}

const models = sessionModels.map((m) => ({ label: m.name, value: m.id }))

export default function SettingsDialog() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const [page, setPage] = React.useState<PageId>("general")
  const label = t.pages[page]
  // The block opens on load, not from a click or a key: focus goes to the dialog itself, so no
  // ring is drawn on the first field before anyone has touched the page. Tab reaches the fields.
  const popupRef = React.useRef<HTMLDivElement>(null)
  const languages = (["system", "en", "zh"] as const).map((value) => ({ value, label: t.languages[value] }))

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      {/* The screen behind the dialog is empty; its heading names it for the page outline. */}
      <h1 className="sr-only">{t.title}</h1>
      <Dialog defaultOpen>
        <DialogTrigger render={<Button variant="outline" />}>
          <SettingsIcon />
          {t.open}
        </DialogTrigger>
        <DialogContent ref={popupRef} initialFocus={popupRef} tabIndex={-1} className="flex h-[calc(100svh-2rem)] sm:h-[min(40rem,calc(100svh-2rem))] flex-col gap-0 overflow-hidden p-0 [--dialog-pad:--spacing(4)] [--dialog-top:--spacing(4)] [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-4xl md:flex-row">
          <DialogTitle className="sr-only">{t.title}</DialogTitle>
          <nav
            aria-label={t.nav}
            className="bg-sidebar flex shrink-0 gap-1 overflow-x-auto border-b p-2 max-md:pe-12 max-md:[mask-image:linear-gradient(to_left,transparent_2.75rem,black_4.5rem)] md:w-56 md:flex-col md:gap-4 md:overflow-y-auto md:border-r md:border-b-0 md:p-3"
          >
            {pages.map((g) => (
              <div key={g.group} className="flex shrink-0 gap-1 md:flex-col md:gap-px">
                <p className="text-muted-foreground px-2 pb-1 text-xs font-medium max-md:hidden">{t.groups[g.group]}</p>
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
                        ? "bg-sidebar-accent text-foreground font-medium"
                        : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground"
                    )}
                  >
                    <NavIcon icon={p.icon} color={p.color} />
                    <span className="flex-1">{t.pages[p.id]}</span>
                    {p.count ? (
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
            <header className="flex h-14 shrink-0 items-center border-b px-6 pr-14 max-md:hidden">
              <h2 className="font-heading text-base font-medium">{label}</h2>
            </header>
            <div
              tabIndex={0}
              role="region"
              aria-label={t.region(label)}
              className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-6 py-6 [--scroll-fade-size:--spacing(8)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <FieldGroup className="max-w-xl">
                <Field>
                  <FieldLabel htmlFor="settings-name">{t.workspace}</FieldLabel>
                  <Input id="settings-name" defaultValue="penguin-harness" />
                  <FieldDescription>{t.workspaceHint}</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel>{t.language}</FieldLabel>
                  <Select items={languages} defaultValue="system">
                    <SelectTrigger className="w-56" aria-label={t.language}>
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
                  <FieldLabel>{t.model}</FieldLabel>
                  <Select items={models} defaultValue="opus">
                    <SelectTrigger className="w-56" aria-label={t.model}>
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
                  <FieldDescription>{t.modelHint}</FieldDescription>
                </Field>
                <FieldSeparator />
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-enter">{t.enter}</FieldLabel>
                    <FieldDescription>{t.enterHint}</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-enter" defaultChecked />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-resume">{t.resume}</FieldLabel>
                    <FieldDescription>{t.resumeHint}</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-resume" defaultChecked />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="settings-telemetry">{t.crash}</FieldLabel>
                    <FieldDescription>{t.crashHint}</FieldDescription>
                  </FieldContent>
                  <Switch id="settings-telemetry" />
                </Field>
                <FieldSeparator />
                <Field>
                  <FieldLabel htmlFor="settings-root">{t.folder}</FieldLabel>
                  <Input id="settings-root" defaultValue="~/Library/Application Support/PenguinHarness" className="font-mono" />
                  <FieldDescription>{t.folderHint}</FieldDescription>
                </Field>
              </FieldGroup>
            </div>
            <DialogFooter className="m-0! flex-row! justify-end! px-6! pt-2! pb-6!">
              <DialogClose render={<Button variant="outline" />}>{t.cancel}</DialogClose>
              <Button>{t.save}</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  )
}

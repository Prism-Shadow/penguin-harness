import * as React from "react"
import { BellIcon, BotIcon, PaletteIcon, TriangleAlertIcon, UserIcon } from "kubai-icons-react"
import { SidebarIcon } from "kubai-icons-react/line"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  AppShellHeader,
  Button,
  Input,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFooter,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  PageFrame,
  RadioGroup,
  RadioGroupItem,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsHero,
  SettingsHeroMedia,
  SettingsHeroTitle,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Switch,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { NavIcon } from "../site/nav-icon"

import { person, sessionModels } from "./demo-data"

export const meta = {
  description: {
    en: "Settings with one page for each purpose",
    zh: "按用途分页的设置",
  },
  category: "settings",
  height: 760,
  replaces: "PenguinHarness settings pages (SettingsSection, SettingRow)",
} as const

type SectionId = "profile" | "appearance" | "agents" | "notifications" | "danger"

const copy = {
  en: {
    title: "Settings",
    nav: "Settings sections",
    sections: {
      profile: "Profile",
      appearance: "Appearance",
      agents: "Agents",
      notifications: "Notifications",
      danger: "Reset",
    } as Record<SectionId, string>,
    name: "Display name",
    nameHint: "Shown on chats you share and in review comments.",
    email: "Email",
    emailHint: "Where finished-run summaries are sent. Never shown to others.",
    theme: "Theme",
    themes: { light: "Light", dark: "Dark", system: "System" },
    language: "Language",
    density: "Compact rows",
    model: "Default model",
    modelHint: "New chats start on this model. A chat can switch later.",
    approvals: "Permission mode",
    approvalModes: [
      { value: "ask", label: "Always ask", hint: "Each shell command and file write waits for you." },
      { value: "edits", label: "Allow edits", hint: "Edits inside the project run; shell commands still ask." },
      { value: "all", label: "Allow all", hint: "Only actions outside the project folder ask." },
    ],
    notifyDone: "A run finishes",
    notifyDoneHint: "A desktop notification with the run’s summary.",
    notifyWait: "An agent is waiting for approval",
    notifyWaitHint: "Also plays a sound if the app is in the background.",
    notifyDigest: "Weekly usage digest",
    notifyDigestHint: "Tokens and spend per project, every Monday.",
    undo: "Undo changes",
    save: "Save",
    open: "Show settings pages",
    reset: "Reset all settings",
    resetAsk: "Reset all settings?",
    resetWhat: "Every setting goes back to its default. Chats and files are kept.",
    cancel: "Cancel",
    resetHint: "Chats and files are kept.",
    resetAction: "Reset settings",
  },
  zh: {
    title: "设置",
    nav: "设置分区",
    sections: {
      profile: "个人资料",
      appearance: "外观",
      agents: "Agent",
      notifications: "通知",
      danger: "重置",
    } as Record<SectionId, string>,
    name: "显示名称",
    nameHint: "显示在你分享的对话和评审评论里。",
    email: "邮箱",
    emailHint: "运行结束后的摘要会发到这里，不会展示给他人。",
    theme: "主题",
    themes: { light: "浅色", dark: "深色", system: "跟随系统" },
    language: "语言",
    density: "紧凑行距",
    model: "默认模型",
    modelHint: "新对话使用这个模型，之后可以在对话里切换。",
    approvals: "权限模式",
    approvalModes: [
      { value: "ask", label: "总是询问", hint: "每条 shell 命令和每次写文件都等你批准。" },
      { value: "edits", label: "放行编辑", hint: "项目内的编辑直接执行，shell 命令仍会询问。" },
      { value: "all", label: "全部放行", hint: "只有项目文件夹以外的操作才会询问。" },
    ],
    notifyDone: "运行结束时",
    notifyDoneHint: "弹出桌面通知，附带本次运行的摘要。",
    notifyWait: "Agent 等待审批时",
    notifyWaitHint: "应用在后台时还会播放提示音。",
    notifyDigest: "每周用量摘要",
    notifyDigestHint: "每周一发送各 Project 的 Token 用量和花费。",
    undo: "撤销更改",
    save: "保存",
    open: "显示设置页面",
    reset: "重置所有设置",
    resetAsk: "重置所有设置？",
    resetWhat: "每项设置都恢复为默认值。对话和文件都会保留。",
    cancel: "取消",
    resetHint: "对话和文件都会保留。",
    resetAction: "重置设置",
  },
}

const icons: Record<SectionId, typeof UserIcon> = {
  profile: UserIcon,
  appearance: PaletteIcon,
  agents: BotIcon,
  notifications: BellIcon,
  danger: TriangleAlertIcon,
}

/** "System" in the page's language; each language names itself. */
const languages = (system: string) => [
  { value: "system", label: system },
  { value: "en", label: "English" },
  { value: "zh", label: "简体中文" },
]

const models = sessionModels.map((m) => ({ value: m.id, label: m.name }))

type Profile = { name: string; email: string }

export default function SettingsPage() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const [page, setPage] = React.useState<SectionId>("appearance")
  // Kept here, so what is typed on a page is still there after a look at another one.
  const [saved, setSaved] = React.useState<Profile>({ name: person.name, email: person.email })
  const [draft, setDraft] = React.useState(saved)

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>{t.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu aria-label={t.nav}>
                {(Object.keys(t.sections) as SectionId[]).map((id) => (
                  <SidebarMenuItem key={id}>
                    <SidebarMenuButton
                      isActive={id === page}
                      aria-current={id === page ? "page" : undefined}
                      onClick={() => setPage(id)}
                    >
                      <NavIcon icon={icons[id]} />
                      <span>{t.sections[id]}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
      <SidebarInset>
        <AppShellHeader className="md:hidden">
          <SidebarTrigger aria-label={t.open}>
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
        </AppShellHeader>
        <PageFrame className="flex flex-col gap-6">
          <SettingsHero>
            <SettingsHeroMedia>
              <NavIcon icon={icons[page]} className="size-10" />
            </SettingsHeroMedia>
            <SettingsHeroTitle>{t.sections[page]}</SettingsHeroTitle>
          </SettingsHero>
          {page === "profile" ? (
            <ProfilePage draft={draft} onChange={setDraft} saved={saved} onSave={() => setSaved(draft)} />
          ) : page === "appearance" ? (
            <AppearancePage />
          ) : page === "agents" ? (
            <AgentsPage />
          ) : page === "notifications" ? (
            <NotificationsPage />
          ) : (
            <ResetPage />
          )}
        </PageFrame>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** One setting: what it is, one line about it, and its control at the end. */
function Row({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Item>
      <ItemContent>
        <ItemTitle id={id}>{title}</ItemTitle>
        {hint ? <ItemDescription>{hint}</ItemDescription> : null}
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  )
}

function Choice({ labelledBy, items, defaultValue }: { labelledBy: string; items: { value: string; label: string }[]; defaultValue: string }) {
  return (
    <Select items={items} defaultValue={defaultValue}>
      <SelectTrigger variant="plain" aria-labelledby={labelledBy}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Text is saved with a button, which shows once something changed. */
function ProfilePage({
  draft,
  saved,
  onChange,
  onSave,
}: {
  draft: Profile
  saved: Profile
  onChange: (profile: Profile) => void
  onSave: () => void
}) {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const changed = draft.name !== saved.name || draft.email !== saved.email
  return (
    <InsetGroup>
      <InsetGroupContent>
        <Row id="profile-name" title={t.name} hint={t.nameHint}>
          <Input aria-labelledby="profile-name" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        </Row>
        <Row id="profile-email" title={t.email} hint={t.emailHint}>
          <Input
            type="email"
            aria-labelledby="profile-email"
            value={draft.email}
            onChange={(e) => onChange({ ...draft, email: e.target.value })}
          />
        </Row>
        <InsetGroupFooter open={changed}>
          <Button variant="outline" size="sm" onClick={() => onChange(saved)}>
            {t.undo}
          </Button>
          <Button size="sm" onClick={onSave}>
            {t.save}
          </Button>
        </InsetGroupFooter>
      </InsetGroupContent>
    </InsetGroup>
  )
}

/** A switch or a choice is saved at once. */
function AppearancePage() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <InsetGroup>
      <InsetGroupContent>
        <Row id="appearance-theme" title={t.theme}>
          <Segmented defaultValue="system" aria-labelledby="appearance-theme">
            <SegmentedItem value="light">{t.themes.light}</SegmentedItem>
            <SegmentedItem value="dark">{t.themes.dark}</SegmentedItem>
            <SegmentedItem value="system">{t.themes.system}</SegmentedItem>
          </Segmented>
        </Row>
        <Row id="appearance-language" title={t.language}>
          <Choice labelledBy="appearance-language" items={languages(t.themes.system)} defaultValue="system" />
        </Row>
        <Row id="appearance-density" title={t.density}>
          <Switch aria-labelledby="appearance-density" />
        </Row>
      </InsetGroupContent>
    </InsetGroup>
  )
}

function AgentsPage() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <>
      <InsetGroup>
        <InsetGroupContent>
          <Row id="agents-model" title={t.model} hint={t.modelHint}>
            <Choice labelledBy="agents-model" items={models} defaultValue="opus" />
          </Row>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel id="agents-approvals">{t.approvals}</InsetGroupLabel>
        <RadioGroup defaultValue="edits" aria-labelledby="agents-approvals">
          <InsetGroupContent>
            {t.approvalModes.map((mode) => (
              <Item key={mode.value} render={<label />}>
                <ItemContent>
                  <ItemTitle>{mode.label}</ItemTitle>
                  <ItemDescription>{mode.hint}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <RadioGroupItem value={mode.value} />
                </ItemActions>
              </Item>
            ))}
          </InsetGroupContent>
        </RadioGroup>
      </InsetGroup>
    </>
  )
}

function NotificationsPage() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <InsetGroup>
      <InsetGroupContent>
        <Row id="notify-done" title={t.notifyDone} hint={t.notifyDoneHint}>
          <Switch defaultChecked aria-labelledby="notify-done" />
        </Row>
        <Row id="notify-wait" title={t.notifyWait} hint={t.notifyWaitHint}>
          <Switch defaultChecked aria-labelledby="notify-wait" />
        </Row>
        <Row id="notify-digest" title={t.notifyDigest} hint={t.notifyDigestHint}>
          <Switch aria-labelledby="notify-digest" />
        </Row>
      </InsetGroupContent>
    </InsetGroup>
  )
}

function ResetPage() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <InsetGroup>
      <InsetGroupContent>
        <Row id="reset" title={t.reset} hint={t.resetHint}>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="destructive" />}>{t.resetAction}</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t.resetAsk}</AlertDialogTitle>
                <AlertDialogDescription>{t.resetWhat}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                <AlertDialogAction variant="destructive">{t.resetAction}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Row>
      </InsetGroupContent>
    </InsetGroup>
  )
}

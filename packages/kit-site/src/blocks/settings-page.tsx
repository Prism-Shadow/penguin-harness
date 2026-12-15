import * as React from "react"
// The section nav is PenguinHarness's own sidebar: Kubai icons through NavIcon, destinations in colour and controls in line.
import {
  BellIcon,
  BotIcon,
  PaletteIcon,
  TriangleAlertIcon,
  UserIcon,
} from "kubai-icons-react"
import { NavIcon } from "../site/nav-icon"

import {
  Button,
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Input,
  RadioGroup,
  RadioGroupItem,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Switch,
  cn,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { person, sessionModels } from "./demo-data"

export const meta = {
  description: {
    en: "Settings page with a section list",
    zh: "带分区导航的设置页",
  },
  category: "settings",
  height: 900,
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
      danger: "Danger zone",
    } as Record<SectionId, string>,
    name: "Display name",
    appearanceLead: "Saved on this machine",
    nameHint: "Shown on sessions you share and in review comments.",
    email: "Email",
    emailHint: "Where finished-run summaries are sent. Never shown to others.",
    theme: "Theme",
    themes: { light: "Light", dark: "Dark", system: "System" },
    language: "Language",
    density: "Compact rows",
    model: "Default model",
    modelHint: "New sessions start on this model. A session can switch later.",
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
    reset: "Reset all settings",
    resetHint: "Sessions and files are kept.",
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
      danger: "危险操作",
    } as Record<SectionId, string>,
    name: "显示名称",
    appearanceLead: "只保存在这台机器上",
    nameHint: "显示在你分享的会话和评审评论里。",
    email: "邮箱",
    emailHint: "运行结束后的摘要会发到这里，不会展示给他人。",
    theme: "主题",
    themes: { light: "浅色", dark: "深色", system: "跟随系统" },
    language: "语言",
    density: "紧凑行距",
    model: "默认模型",
    modelHint: "新会话使用这个模型，之后可以在会话里切换。",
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
    reset: "重置所有设置",
    resetHint: "会话和文件都会保留。",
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

function Section({ id, title, children }: { id: SectionId; title: string; children: React.ReactNode }) {
  return (
    <section id={`settings-${id}`} aria-label={title} className="scroll-mt-6">
      {children}
    </section>
  )
}

export default function SettingsPage() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [active, setActive] = React.useState<SectionId>("profile")
  const ids = Object.keys(t.sections) as SectionId[]
  const languageItems = languages(t.themes.system)

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t.title}</h1>
      </header>
      <Separator />
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
        <nav aria-label={t.nav} className="shrink-0 lg:w-48">
          <ul className="scroll-fade-x -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-6 lg:flex-col lg:overflow-visible lg:scroll-fade-none">
            {ids.map((id) => {
              const Icon = icons[id]
              return (
                <li key={id} className="shrink-0">
                  <a
                    href={`#settings-${id}`}
                    aria-current={id === active ? "true" : undefined}
                    onClick={() => setActive(id)}
                    className={cn(
                      "relative flex h-8 items-center gap-2 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
                      "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
                      id === active
                        ? "bg-accent text-foreground font-medium"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <NavIcon icon={Icon} />
                    {t.sections[id]}
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="flex max-w-xl min-w-0 flex-1 flex-col gap-10">
          <Section id="profile" title={t.sections.profile}>
            <FieldSet>
              <FieldLegend>{t.sections.profile}</FieldLegend>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="sp-name">{t.name}</FieldLabel>
                  <Input id="sp-name" defaultValue={person.name} />
                  <FieldDescription>{t.nameHint}</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="sp-email">{t.email}</FieldLabel>
                  <Input id="sp-email" type="email" defaultValue={person.email} />
                  <FieldDescription>{t.emailHint}</FieldDescription>
                </Field>
              </FieldGroup>
            </FieldSet>
          </Section>

          <FieldSeparator />

          <Section id="appearance" title={t.sections.appearance}>
            <FieldSet>
              <FieldLegend>{t.sections.appearance}</FieldLegend>
              <FieldDescription>{t.appearanceLead}</FieldDescription>
              <FieldGroup>
                <Field>
                  <FieldLabel id="sp-theme-label">{t.theme}</FieldLabel>
                  <Segmented defaultValue="system" aria-labelledby="sp-theme-label" className="w-full sm:w-80">
                    <SegmentedItem value="light">{t.themes.light}</SegmentedItem>
                    <SegmentedItem value="dark">{t.themes.dark}</SegmentedItem>
                    <SegmentedItem value="system">{t.themes.system}</SegmentedItem>
                  </Segmented>
                </Field>
                <Field>
                  <FieldLabel>{t.language}</FieldLabel>
                  <Select items={languageItems} defaultValue="system">
                    <SelectTrigger className="w-full sm:w-56" aria-label={t.language}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {languageItems.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="sp-density">{t.density}</FieldLabel>
                  </FieldContent>
                  <Switch id="sp-density" />
                </Field>
              </FieldGroup>
            </FieldSet>
          </Section>

          <FieldSeparator />

          <Section id="agents" title={t.sections.agents}>
            <FieldSet>
              <FieldLegend>{t.sections.agents}</FieldLegend>
              <FieldGroup>
                <Field>
                  <FieldLabel>{t.model}</FieldLabel>
                  <Select items={models} defaultValue="opus">
                    <SelectTrigger className="w-full sm:w-56" aria-label={t.model}>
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
                <FieldSet>
                  <FieldLegend variant="label">{t.approvals}</FieldLegend>
                  <RadioGroup defaultValue="edits">
                    {t.approvalModes.map((m) => (
                      <FieldLabel key={m.value} htmlFor={`sp-approve-${m.value}`}>
                        <Field orientation="horizontal">
                          <FieldContent>
                            <span className="font-medium">{m.label}</span>
                            <FieldDescription>{m.hint}</FieldDescription>
                          </FieldContent>
                          <RadioGroupItem value={m.value} id={`sp-approve-${m.value}`} />
                        </Field>
                      </FieldLabel>
                    ))}
                  </RadioGroup>
                </FieldSet>
              </FieldGroup>
            </FieldSet>
          </Section>

          <FieldSeparator />

          <Section id="notifications" title={t.sections.notifications}>
            <FieldSet>
              <FieldLegend>{t.sections.notifications}</FieldLegend>
              <FieldGroup>
                {(
                  [
                    ["done", t.notifyDone, t.notifyDoneHint, true],
                    ["wait", t.notifyWait, t.notifyWaitHint, true],
                    ["digest", t.notifyDigest, t.notifyDigestHint, false],
                  ] as const
                ).map(([key, label, hint, on]) => (
                  <Field key={key} orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={`sp-notify-${key}`}>{label}</FieldLabel>
                      <FieldDescription>{hint}</FieldDescription>
                    </FieldContent>
                    <Switch id={`sp-notify-${key}`} defaultChecked={on} />
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
          </Section>

          <Section id="danger" title={t.sections.danger}>
            <Card>
              <CardHeader>
                <CardTitle>{t.reset}</CardTitle>
                <CardDescription>{t.resetHint}</CardDescription>
                <CardAction>
                  <Button variant="destructive">{t.resetAction}</Button>
                </CardAction>
              </CardHeader>
            </Card>
          </Section>
        </div>
      </div>
    </main>
  )
}

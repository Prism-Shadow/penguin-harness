import * as React from "react"
import { BellIcon, BotIcon, PaletteIcon, TriangleAlertIcon, UserIcon } from "lucide-react"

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

export const meta = {
  description: {
    en: "A settings page: a list of sections beside the form, each section a group of fields that apply as they change, and a danger zone at the end.",
    zh: "设置页：左侧是分区列表，右侧是表单；每个分区是一组改动即生效的字段，最后是危险操作区。",
  },
  category: "settings",
  height: 900,
  replaces: "PenguinHarness settings pages (SettingsSection, SettingRow)",
} as const

type SectionId = "profile" | "appearance" | "agents" | "notifications" | "danger"

const copy = {
  en: {
    title: "Settings",
    lead: "Manage your profile, how the app looks and how agents behave.",
    nav: "Settings sections",
    sections: {
      profile: "Profile",
      appearance: "Appearance",
      agents: "Agents",
      notifications: "Notifications",
      danger: "Danger zone",
    } as Record<SectionId, string>,
    name: "Display name",
    leads: {
      profile: "How you appear on shared sessions and where summaries go.",
      appearance: "How the app looks on this device.",
      agents: "What new sessions start with and what agents may do alone.",
      notifications: "When the app should get your attention.",
    } as Record<Exclude<SectionId, "danger">, string>,
    nameHint: "Shown on sessions you share and in review comments.",
    email: "Email",
    emailHint: "Where finished-run summaries are sent. Never shown to others.",
    theme: "Theme",
    themes: { light: "Light", dark: "Dark", system: "System" },
    language: "Language",
    density: "Compact rows",
    densityHint: "Fit more sessions and messages on a screen.",
    model: "Default model",
    modelHint: "New sessions start on this model. A session can switch later.",
    approvals: "Approvals",
    approvalsHint: "What an agent may do without asking you first.",
    approvalModes: [
      { value: "ask", label: "Ask every time", hint: "Each shell command and file write waits for you." },
      { value: "edits", label: "Allow file edits", hint: "Edits inside the project run; shell commands still ask." },
      { value: "all", label: "Allow everything in the project", hint: "Only actions outside the project folder ask." },
    ],
    notifyDone: "A run finishes",
    notifyDoneHint: "A desktop notification with the run's summary.",
    notifyWait: "An agent is waiting for approval",
    notifyWaitHint: "Also plays a sound if the app is in the background.",
    notifyDigest: "Weekly usage digest",
    notifyDigestHint: "Tokens and spend per project, every Monday.",
    reset: "Reset all settings",
    resetHint: "Puts every setting back to its default. Sessions and files are kept.",
    resetAction: "Reset settings",
  },
  zh: {
    title: "设置",
    lead: "管理你的个人资料、应用外观以及智能体的行为。",
    nav: "设置分区",
    sections: {
      profile: "个人资料",
      appearance: "外观",
      agents: "智能体",
      notifications: "通知",
      danger: "危险操作",
    } as Record<SectionId, string>,
    name: "显示名称",
    leads: {
      profile: "你在共享会话里的显示方式，以及摘要发往哪里。",
      appearance: "这台设备上应用的外观。",
      agents: "新会话的默认设置，以及智能体可以自行做的事。",
      notifications: "应用何时需要提醒你。",
    } as Record<Exclude<SectionId, "danger">, string>,
    nameHint: "显示在你分享的会话和评审评论里。",
    email: "邮箱",
    emailHint: "运行结束后的摘要会发到这里，不会展示给他人。",
    theme: "主题",
    themes: { light: "浅色", dark: "深色", system: "跟随系统" },
    language: "语言",
    density: "紧凑行距",
    densityHint: "一屏显示更多会话和消息。",
    model: "默认模型",
    modelHint: "新会话使用这个模型，之后可以在会话里切换。",
    approvals: "审批",
    approvalsHint: "智能体无需先问你就能做的事。",
    approvalModes: [
      { value: "ask", label: "每次都询问", hint: "每条 shell 命令和每次写文件都等你批准。" },
      { value: "edits", label: "允许编辑文件", hint: "项目内的编辑直接执行，shell 命令仍会询问。" },
      { value: "all", label: "允许项目内的一切操作", hint: "只有项目文件夹以外的操作才会询问。" },
    ],
    notifyDone: "运行结束时",
    notifyDoneHint: "弹出桌面通知，附带本次运行的摘要。",
    notifyWait: "智能体等待审批时",
    notifyWaitHint: "应用在后台时还会播放提示音。",
    notifyDigest: "每周用量摘要",
    notifyDigestHint: "每周一发送各项目的 token 用量和花费。",
    reset: "重置所有设置",
    resetHint: "把所有设置恢复为默认值，会话和文件都会保留。",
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

const models = [
  { value: "opus", label: "Claude Opus" },
  { value: "sonnet", label: "Claude Sonnet" },
  { value: "haiku", label: "Claude Haiku" },
]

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
        <p className="text-muted-foreground text-sm">{t.lead}</p>
      </header>
      <Separator />
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
        <nav aria-label={t.nav} className="shrink-0 lg:w-48">
          <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-6 lg:flex-col lg:overflow-visible">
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
                    <Icon />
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
              <FieldDescription>{t.leads.profile}</FieldDescription>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="sp-name">{t.name}</FieldLabel>
                  <Input id="sp-name" defaultValue="Mia Lin" />
                  <FieldDescription>{t.nameHint}</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="sp-email">{t.email}</FieldLabel>
                  <Input id="sp-email" type="email" defaultValue="mia.lin.platform-infrastructure@example-company.com" />
                  <FieldDescription>{t.emailHint}</FieldDescription>
                </Field>
              </FieldGroup>
            </FieldSet>
          </Section>

          <FieldSeparator />

          <Section id="appearance" title={t.sections.appearance}>
            <FieldSet>
              <FieldLegend>{t.sections.appearance}</FieldLegend>
              <FieldDescription>{t.leads.appearance}</FieldDescription>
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
                    <FieldDescription>{t.densityHint}</FieldDescription>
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
              <FieldDescription>{t.leads.agents}</FieldDescription>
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
                  <FieldDescription>{t.approvalsHint}</FieldDescription>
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
              <FieldDescription>{t.leads.notifications}</FieldDescription>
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

import * as React from "react"
import { BotIcon, FolderGit2Icon, PlayIcon, ServerIcon, SettingsIcon, SquareTerminalIcon } from "lucide-react"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  useComboboxAnchor,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Pickers", zh: "选择器" },
  covers: ["select", "combobox", "command"],
}

const LONG_MODEL = "claude-opus-5-5-20261201-preview-extended-thinking-1m-context"
const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"

const normal = {
  en: {
    sections: {
      selects: "Select, closed",
      selectOpen: "Select, open",
      combobox: "Combobox, open",
      comboboxEmpty: "Combobox, no matches",
      chips: "Combobox, multiple",
      command: "Command",
      commandEmpty: "Command, no matches",
    },
    model: { label: "Model", description: "Used for new sessions.", placeholder: "Choose a model" },
    machine: { label: "Machine", error: "This machine is offline. Pick another one." },
    disabled: { label: "Permission mode", value: "Always ask" },
    groups: { anthropic: "Anthropic", local: "Local" },
    models: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"],
    localModels: ["Qwen3 Coder 30B", "Llama 4 Scout"],
    machines: ["This Mac", "build-box-02", "gpu-runner"],
    projects: ["penguin-harness", "theme-pack", "docs", "landing", "kit-site"],
    projectPlaceholder: "Search projects…",
    noMatch: "No projects match.",
    query: "zzz-not-a-project",
    reviewers: ["Lena Park", "Wei Chen", "Sam Ortiz", "Priya Nair"],
    reviewerPlaceholder: "Add a reviewer…",
    command: {
      placeholder: "Type a command or search…",
      empty: "No results.",
      query: "deploy to production",
      sessions: "Sessions",
      settings: "Settings",
      items: [
        { label: "New session", icon: "play", shortcut: "⌘N" },
        { label: "Resume “Fix flaky e2e in session list”", icon: "bot", shortcut: "" },
        { label: "Open terminal on build-box-02", icon: "terminal", shortcut: "⌃`" },
      ],
      settingItems: [
        { label: "Machines", icon: "server", shortcut: "" },
        { label: "Projects", icon: "folder", shortcut: "" },
        { label: "Preferences", icon: "settings", shortcut: "⌘," },
      ],
    },
  },
  zh: {
    sections: {
      selects: "下拉选择（收起）",
      selectOpen: "下拉选择（展开）",
      combobox: "组合框（展开）",
      comboboxEmpty: "组合框（无匹配）",
      chips: "组合框（多选）",
      command: "命令面板",
      commandEmpty: "命令面板（无匹配）",
    },
    model: { label: "模型", description: "用于新建的会话。", placeholder: "选择模型" },
    machine: { label: "机器", error: "这台机器已离线，请选择其他机器。" },
    disabled: { label: "权限模式", value: "总是询问" },
    groups: { anthropic: "Anthropic", local: "本地" },
    models: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"],
    localModels: ["Qwen3 Coder 30B", "Llama 4 Scout"],
    machines: ["这台 Mac", "build-box-02", "gpu-runner"],
    projects: ["penguin-harness", "theme-pack", "文档站", "落地页", "kit-site"],
    projectPlaceholder: "搜索项目…",
    noMatch: "没有匹配的项目。",
    query: "不存在的项目",
    reviewers: ["林晓", "陈伟", "Sam Ortiz", "Priya Nair"],
    reviewerPlaceholder: "添加审阅人…",
    command: {
      placeholder: "输入命令或搜索…",
      empty: "没有结果。",
      query: "部署到生产环境",
      sessions: "会话",
      settings: "设置",
      items: [
        { label: "新建会话", icon: "play", shortcut: "⌘N" },
        { label: "继续「修复会话列表中不稳定的 e2e 测试」", icon: "bot", shortcut: "" },
        { label: "在 build-box-02 上打开终端", icon: "terminal", shortcut: "⌃`" },
      ],
      settingItems: [
        { label: "机器", icon: "server", shortcut: "" },
        { label: "项目", icon: "folder", shortcut: "" },
        { label: "偏好设置", icon: "settings", shortcut: "⌘," },
      ],
    },
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    model: { label: "Model used for every new session in this project unless the session picks its own", description: "", placeholder: "Choose one of 1,234,567 models available to Northwind Industries Holdings" },
    machine: { label: "M", error: `${LONG_MACHINE} went offline 1,234,567 seconds ago. Pick another machine or ask ${EMAIL} to restart it.` },
    disabled: { label: "Permission mode", value: "Allow edits to files under packages/kit/src/components without asking" },
    models: [LONG_MODEL, "Claude Opus 5.5 🧠", "O"],
    localModels: ["Qwen3-Coder-480B-A35B-Instruct-FP8-Dynamic-GGUF-Q4_K_M", "通义千问 Qwen3 Coder 30B"],
    machines: [LONG_MACHINE, "M", "🐧 This Mac", "/Volumes/build/northwind/agent-runtime/runners/eu-central-1/spot/7f3a9c"],
    projects: [
      "northwind-industries-holdings-agent-runtime-monorepo-2026",
      "p",
      "🐧 penguin-harness",
      "企鹅 Harness 文档站 (docs)",
      "kit-site/packages/kit/src/components/sidebar.tsx",
    ],
    query: "zzz-not-a-project-at-all-northwind-industries-holdings",
    reviewers: ["Aleksandra Wiśniewska-Kowalczyk", "Jo", EMAIL, "🐧 Penguin Bot", "欧阳娜娜", "Bartholomew Fitzgerald III", "Priya Nair", "Sam Ortiz"],
    command: {
      ...normal.en.command,
      query: "deploy gpu-runner-eu-central-1-spot-instance-7f3a9c to production now",
      items: [
        { label: "N", icon: "play", shortcut: "⌘⇧⌥⌃N" },
        { label: `Resume “Refactor every settings form in packages/web to use the new Field component and keep the tests green on ${LONG_MACHINE}”`, icon: "bot", shortcut: "" },
        { label: `Open terminal on ${LONG_MACHINE}`, icon: "terminal", shortcut: "⌃`" },
      ],
      settingItems: [
        { label: "Machines (1,234,567)", icon: "server", shortcut: "" },
        { label: "🗂️ Projects", icon: "folder", shortcut: "" },
        { label: "Preferences for Northwind Industries Holdings (EMEA, APAC and Americas)", icon: "settings", shortcut: "⌘," },
      ],
    },
  },
  zh: {
    ...normal.zh,
    model: { label: "此项目中每个新会话使用的模型（除非会话自己另行选择）", description: "", placeholder: "从 Northwind Industries Holdings 可用的 1,234,567 个模型中选择" },
    machine: { label: "机", error: `${LONG_MACHINE} 已离线 1,234,567 秒。请选择其他机器，或请 ${EMAIL} 重启它。` },
    disabled: { label: "权限模式", value: "放行编辑 packages/kit/src/components 下的文件，无需询问" },
    models: [LONG_MODEL, "Claude Opus 5.5 🧠", "O"],
    localModels: ["Qwen3-Coder-480B-A35B-Instruct-FP8-Dynamic-GGUF-Q4_K_M", "通义千问 Qwen3 Coder 30B"],
    machines: [LONG_MACHINE, "机", "🐧 这台 Mac", "/Volumes/build/northwind/agent-runtime/runners/eu-central-1/spot/7f3a9c"],
    projects: [
      "northwind-industries-holdings-agent-runtime-monorepo-2026",
      "p",
      "🐧 penguin-harness",
      "企鹅 Harness 文档站（docs）",
      "kit-site/packages/kit/src/components/sidebar.tsx",
    ],
    query: "完全不存在的项目 northwind-industries-holdings",
    reviewers: ["欧阳娜娜·Wiśniewska-Kowalczyk", "乔", EMAIL, "🐧 企鹅助手", "林晓", "Bartholomew Fitzgerald III", "Priya Nair", "陈伟"],
    command: {
      ...normal.zh.command,
      query: "把 gpu-runner-eu-central-1-spot-instance-7f3a9c 立即部署到生产环境",
      items: [
        { label: "新", icon: "play", shortcut: "⌘⇧⌥⌃N" },
        { label: `继续「把 packages/web 里的所有设置表单改成新的 Field 组件，并在 ${LONG_MACHINE} 上保持测试通过」`, icon: "bot", shortcut: "" },
        { label: `在 ${LONG_MACHINE} 上打开终端`, icon: "terminal", shortcut: "⌃`" },
      ],
      settingItems: [
        { label: "机器（1,234,567）", icon: "server", shortcut: "" },
        { label: "🗂️ 项目", icon: "folder", shortcut: "" },
        { label: "Northwind Industries Holdings（欧洲、亚太和美洲区）的偏好设置", icon: "settings", shortcut: "⌘," },
      ],
    },
  },
}

const icons = {
  play: PlayIcon,
  bot: BotIcon,
  terminal: SquareTerminalIcon,
  server: ServerIcon,
  folder: FolderGit2Icon,
  settings: SettingsIcon,
} as const

function ModelSelect({ c, open, invalid, disabled }: { c: Copy; open?: boolean; invalid?: boolean; disabled?: boolean }) {
  const items = [...c.models, ...c.localModels].map((m) => ({ label: m, value: m }))
  return (
    <Select items={items} defaultValue={c.models[0]} open={open || undefined} disabled={disabled}>
      <SelectTrigger className="w-full max-w-sm" aria-label={c.model.label} aria-invalid={invalid || undefined}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>{c.groups.anthropic}</SelectLabel>
          {c.models.map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>{c.groups.local}</SelectLabel>
          {c.localModels.map((m, i) => (
            <SelectItem key={m} value={m} disabled={i === 1}>
              {m}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function ProjectCombobox({ c, query }: { c: Copy; query?: string }) {
  return (
    <Combobox items={c.projects} open defaultInputValue={query}>
      <ComboboxInput placeholder={c.projectPlaceholder} className="w-full max-w-sm" />
      <ComboboxContent>
        <ComboboxEmpty>{c.noMatch}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

function ReviewerChips({ c }: { c: Copy }) {
  const anchor = useComboboxAnchor()
  return (
    <Combobox multiple items={c.reviewers} defaultValue={c.reviewers.slice(0, c.reviewers.length > 4 ? 6 : 2)}>
      <ComboboxChips ref={anchor} className="w-full max-w-sm">
        <ComboboxValue>
          {(values: string[]) => (
            <React.Fragment>
              {values.map((v) => (
                <ComboboxChip key={v}>{v}</ComboboxChip>
              ))}
              <ComboboxChipsInput placeholder={c.reviewerPlaceholder} />
            </React.Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{c.noMatch}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

function Palette({ c, query }: { c: Copy; query?: string }) {
  const [value, setValue] = React.useState(query ?? "")
  const item = (it: Copy["command"]["items"][number], i: number) => {
    const Icon = icons[it.icon as keyof typeof icons]
    return (
      <CommandItem key={i} disabled={i === 2}>
        <Icon />
        <span>{it.label}</span>
        {it.shortcut ? <CommandShortcut>{it.shortcut}</CommandShortcut> : null}
      </CommandItem>
    )
  }
  return (
    <Command className="max-w-md rounded-lg border">
      <CommandInput placeholder={c.command.placeholder} value={value} onValueChange={setValue} />
      <CommandList>
        <CommandEmpty>{c.command.empty}</CommandEmpty>
        <CommandGroup heading={c.command.sessions}>{c.command.items.map(item)}</CommandGroup>
        <CommandSeparator />
        <CommandGroup heading={c.command.settings}>
          {c.command.settingItems.map((it, i) => item(it, i + 10))}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

export default function PickersStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="pickers" meta={meta}>
      <Section id="selects" title={c.sections.selects}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Field>
            <FieldLabel>{c.model.label}</FieldLabel>
            <ModelSelect c={c} />
            {c.model.description ? <FieldDescription>{c.model.description}</FieldDescription> : null}
          </Field>
          <Field data-invalid>
            <FieldLabel>{c.machine.label}</FieldLabel>
            <Select items={c.machines.map((m) => ({ label: m, value: m }))} defaultValue={c.machines[0]}>
              <SelectTrigger className="w-full max-w-sm" aria-invalid aria-label={c.machine.label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {c.machines.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError>{c.machine.error}</FieldError>
          </Field>
          <Field data-disabled>
            <FieldLabel>{c.disabled.label}</FieldLabel>
            <Select items={[{ label: c.disabled.value, value: "x" }]} defaultValue="x" disabled>
              <SelectTrigger className="w-full max-w-sm" aria-label={c.disabled.label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="x">{c.disabled.value}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </Section>

      <Section id="select-open" title={c.sections.selectOpen} frame height={420} className="pt-28">
        <ModelSelect c={c} open />
      </Section>

      <Section id="combobox" title={c.sections.combobox} frame height={360}>
        <ProjectCombobox c={c} />
      </Section>

      <Section id="combobox-empty" title={c.sections.comboboxEmpty} frame height={200}>
        <ProjectCombobox c={c} query={c.query} />
      </Section>

      <Section id="chips" title={c.sections.chips}>
        <ReviewerChips c={c} />
      </Section>

      <Section id="command" title={c.sections.command}>
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
          <Palette c={c} />
          <div className="flex flex-col gap-2">
            <span className="text-muted-foreground text-xs">{c.sections.commandEmpty}</span>
            <Palette c={c} query={c.command.query} />
          </div>
        </div>
      </Section>
    </StressPage>
  )
}

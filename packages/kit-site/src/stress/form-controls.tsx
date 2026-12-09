import { BotIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import {
  ColorPicker,
  ColorPickerContent,
  ColorPickerTrigger,
  ColorSwatch,
  ColorSwatches,
  CopyButton,
  DatePicker,
  EditableText,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FileUpload,
  FileUploadDropzone,
  HotkeyInput,
  Link,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  NumberInputUnit,
  Rating,
  PasswordInput,
  SearchInput,
  Segmented,
  SegmentedItem,
  TagInput,
  TagInputItem,
  TimeWheels,
} from "@prismshadow/penguin-kit"

import { Row, Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Form controls", zh: "表单控件" },
  covers: [
    "copy-button",
    "link",
    "segmented",
    "number-input",
    "search-input",
    "password-input",
    "tag-input",
    "hotkey-input",
    "editable-text",
    "rating",
    "file-upload",
    "color-picker",
    "date-picker",
  ],
}

const normal = {
  en: {
    sections: {
      actions: "Copy and links",
      segmented: "Segmented",
      text: "Number, search, tags and shortcuts",
      inline: "Editable text and rating",
      files: "File upload",
      color: "Color",
      dates: "Dates and times",
      open: "Open pickers",
    },
    command: "pnpm add @prismshadow/penguin-kit",
    copyLink: "Copy link",
    linkText: ["Agents follow ", "AGENTS.md", " in each project. Read ", "the model docs", " for limits."],
    manage: "Manage keys",
    theme: { label: "Theme", items: ["Light", "Dark", "System"] },
    range: { label: "Range", items: ["Day", "Week", "Month", "Year"] },
    tokens: { label: "Max output tokens", unit: "tokens", hint: "0–64,000" },
    retries: { label: "Retries", error: "Retries can be at most 10." },
    search: "Search sessions…",
    password: { label: "Gateway password", value: "correct-horse-battery" },
    tags: { label: "Labels", value: ["frontend", "kit", "release"] },
    agents: ["Reviewer", "Release notes writer"],
    hotkey: { label: "Open command palette", conflict: "Already used by New session." },
    title: "Refactor the settings forms",
    titleLabel: "Session title",
    describe: "Add a description",
    ratingLabel: "Rate this answer",
    upload: { label: "Attachments" },
    color: "Label color",
    accents: ["Glacier", "Teal", "Violet", "Magenta", "Slate"],
    date: "Due date",
    period: "Report period",
    time: "Daily digest at",
    at: "Run once at",
  },
  zh: {
    sections: {
      actions: "复制和链接",
      segmented: "分段控件",
      text: "数字、搜索、标签和快捷键",
      inline: "可编辑文本和评分",
      files: "文件上传",
      color: "颜色",
      dates: "日期和时间",
      open: "展开的选择器",
    },
    command: "pnpm add @prismshadow/penguin-kit",
    copyLink: "复制链接",
    linkText: ["Agent 遵循每个项目里的 ", "AGENTS.md", "。各模型的限制见", "模型文档", "。"],
    manage: "管理密钥",
    theme: { label: "主题", items: ["浅色", "深色", "跟随系统"] },
    range: { label: "范围", items: ["日", "周", "月", "年"] },
    tokens: { label: "最大输出 Token", unit: "Token", hint: "0–64,000" },
    retries: { label: "重试次数", error: "重试次数最多为 10。" },
    search: "搜索会话…",
    password: { label: "网关密码", value: "correct-horse-battery" },
    tags: { label: "标签", value: ["前端", "组件库", "发布"] },
    agents: ["审查员", "发布说明撰写者"],
    hotkey: { label: "打开命令面板", conflict: "已被「新建会话」占用。" },
    title: "重构设置页表单",
    titleLabel: "会话标题",
    describe: "添加描述",
    ratingLabel: "为这个回答评分",
    upload: { label: "附件" },
    color: "标签颜色",
    accents: ["冰川", "青绿", "紫罗兰", "品红", "石板"],
    date: "截止日期",
    period: "报告周期",
    time: "每日摘要时间",
    at: "运行时间",
  },
}

type Copy = (typeof normal)["en"]

const PATH = "/Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo/packages/agent-runtime"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    command: `pnpm --filter @prismshadow/penguin-kit-site exec vite --port 7401 --strictPort --root ${PATH}`,
    copyLink: "Copy the shareable link to this session for everyone in Northwind Industries Holdings",
    linkText: ["Agents follow ", `${PATH}/AGENTS.md`, " in each project. Read ", "the model documentation for claude-opus-5-5-20261201-preview-extended-thinking", " 🙏."],
    manage: "Manage API keys for every workspace in your organization",
    theme: { label: "Theme", items: ["Light (high contrast, for bright offices)", "D", "Follow the operating system 🌗"] },
    range: { label: "Range", items: ["Day", "Week", "Month", "Year to date"] },
    tokens: { label: "Maximum output tokens per tool call across every session in this workspace", unit: "tokens per call", hint: "0–1,234,567" },
    retries: { label: "Retries", error: `Retries can be at most 10. Ask ${EMAIL} to raise the limit for this workspace.` },
    search: "Search 1,234,567 sessions by title, branch, machine or model…",
    password: { label: "Password for the self-hosted model gateway on gpu-runner-eu-central-1", value: "x7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4x7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4" },
    tags: { label: "Labels", value: ["gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4", "🚀", "x", EMAIL] },
    agents: ["Reviewer for every pull request in Northwind Industries Holdings", "A"],
    hotkey: { label: "Open the command palette from anywhere in the app, including inside a terminal tab", conflict: `Already used by New session, Fork session and a plugin installed by ${EMAIL}.` },
    title: `Refactor every settings form in ${PATH} to use the new Field component 🙏`,
    titleLabel: "Session title",
    describe: "Add a description that agents read before every turn in this session",
    upload: { label: "Attachments for the agent (images, PDFs, logs up to 10 MB each)" },
    color: "Label color",
    accents: ["Glacier blue (default)", "T", "Violet", "Magenta", "Slate"],
    date: "Due date for the quarterly security review of every agent runtime",
    period: "Report period",
    time: "Daily digest at",
    at: "Run once at",
  },
  zh: {
    ...normal.zh,
    command: `pnpm --filter @prismshadow/penguin-kit-site exec vite --port 7401 --strictPort --root ${PATH}`,
    copyLink: "为 Northwind Industries Holdings 的所有人复制此会话的分享链接",
    linkText: ["Agent 遵循每个项目里的 ", `${PATH}/AGENTS.md`, "。各模型的限制见", "claude-opus-5-5-20261201-preview-extended-thinking 的模型文档", "🙏。"],
    manage: "管理组织内所有工作区的 API 密钥",
    theme: { label: "主题", items: ["浅色（高对比度，适合明亮的办公室）", "暗", "跟随操作系统 🌗"] },
    range: { label: "范围", items: ["日", "周", "月", "今年至今"] },
    tokens: { label: "此工作区所有会话中每次工具调用的最大输出 Token 数", unit: "Token／次", hint: "0–1,234,567" },
    retries: { label: "重试次数", error: `重试次数最多为 10。如需提高此工作区的上限，请联系 ${EMAIL}。` },
    search: "按标题、分支、机器或模型搜索 1,234,567 个会话…",
    password: { label: "gpu-runner-eu-central-1 上自托管模型网关的密码", value: "x7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4x7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4" },
    tags: { label: "标签", value: ["gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4", "🚀", "前", EMAIL] },
    agents: ["Northwind Industries Holdings 所有拉取请求的审查员", "甲"],
    hotkey: { label: "在应用的任何位置（包括终端标签页里）打开命令面板", conflict: `已被「新建会话」「分叉会话」和 ${EMAIL} 安装的插件占用。` },
    title: `把 ${PATH} 里的所有设置表单改成新的 Field 组件🙏`,
    titleLabel: "会话标题",
    describe: "添加一段 Agent 在此会话每一轮之前都会读取的描述",
    upload: { label: "给 Agent 的附件（图片、PDF、日志，每个最大 10 MB）" },
    color: "标签颜色",
    accents: ["冰川蓝（默认）", "青", "紫罗兰", "品红", "石板"],
    date: "所有 Agent 运行时季度安全审查的截止日期",
    period: "报告周期",
    time: "每日摘要时间",
    at: "运行时间",
  },
}

const ACCENTS = ["oklch(0.62 0.14 248)", "oklch(0.64 0.11 195)", "oklch(0.6 0.15 292)", "oklch(0.62 0.17 340)", "oklch(0.55 0.03 258)"]

export default function FormControlsStress() {
  const { pick, worst: isWorst } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="form-controls" meta={meta}>
      <Section id="actions" title={c.sections.actions}>
        <div className="flex flex-col gap-4">
          <div className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border py-1 pr-1 pl-3 font-mono text-sm">
            <span className="min-w-0 truncate" title={c.command}>
              {c.command}
            </span>
            <CopyButton value={c.command} />
          </div>
          <Row>
            <CopyButton value="https://penguin.ooo/s/7f3a9c" variant="outline">
              {c.copyLink}
            </CopyButton>
            <Link variant="standalone" href="#keys">
              {c.manage}
            </Link>
          </Row>
          <p className="max-w-xl text-sm leading-relaxed">
            {c.linkText[0]}
            <Link href="#agents" className="wrap-anywhere">
              {c.linkText[1]}
            </Link>
            {c.linkText[2]}
            <Link href="https://docs.anthropic.com" external>
              {c.linkText[3]}
            </Link>
            {c.linkText[4]}
          </p>
        </div>
      </Section>

      <Section id="segmented" title={c.sections.segmented}>
        <div className="flex flex-col gap-4">
          <Segmented defaultValue="2" aria-label={c.theme.label}>
            {c.theme.items.map((label, i) => (
              <SegmentedItem key={i} value={String(i)}>
                {[<SunIcon key="s" />, <MoonIcon key="m" />, <MonitorIcon key="d" />][i]}
                {label}
              </SegmentedItem>
            ))}
          </Segmented>
          <Segmented size="sm" defaultValue="0" aria-label={c.range.label} className="w-full max-w-sm">
            {c.range.items.map((label, i) => (
              <SegmentedItem key={i} value={String(i)} disabled={i === 3}>
                {label}
              </SegmentedItem>
            ))}
          </Segmented>
        </div>
      </Section>

      <Section id="text" title={c.sections.text}>
        <FieldGroup className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="st-tokens">{c.tokens.label}</FieldLabel>
            <NumberInput defaultValue={isWorst ? 1234567 : 8000} min={0} max={isWorst ? 1234567 : 64000} step={1000}>
              <NumberInputGroup>
                <NumberInputInput id="st-tokens" className="text-left" />
                <NumberInputUnit>{c.tokens.unit}</NumberInputUnit>
                <NumberInputDecrement />
                <NumberInputIncrement />
              </NumberInputGroup>
            </NumberInput>
            <FieldDescription>{c.tokens.hint}</FieldDescription>
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="st-retries">{c.retries.label}</FieldLabel>
            <NumberInput defaultValue={12} min={0} max={10} allowOutOfRange>
              <NumberInputGroup>
                <NumberInputDecrement />
                <NumberInputInput id="st-retries" aria-invalid />
                <NumberInputIncrement />
              </NumberInputGroup>
            </NumberInput>
            <FieldError>{c.retries.error}</FieldError>
          </Field>
          <Field>
            <SearchInput placeholder={c.search} defaultValue={isWorst ? c.tags.value[0] : ""} />
          </Field>
          <Field>
            <FieldLabel htmlFor="st-password">{c.password.label}</FieldLabel>
            <PasswordInput id="st-password" defaultValue={c.password.value} defaultVisible={isWorst} />
          </Field>
          <Field>
            <FieldLabel htmlFor="st-tags">{c.tags.label}</FieldLabel>
            <TagInput id="st-tags" defaultValue={c.tags.value} />
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="st-hotkey">{c.hotkey.label}</FieldLabel>
            <HotkeyInput id="st-hotkey" defaultValue="mod+shift+alt+k" aria-invalid />
            <FieldError>{c.hotkey.conflict}</FieldError>
          </Field>
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {c.agents.map((a) => (
              <TagInputItem key={a} onRemove={() => {}}>
                <BotIcon />
                {a}
              </TagInputItem>
            ))}
          </div>
        </FieldGroup>
      </Section>

      <Section id="inline" title={c.sections.inline}>
        <div className="flex flex-col gap-4">
          <h3 className="font-heading text-lg font-semibold">
            <EditableText defaultValue={c.title} aria-label={c.titleLabel} />
          </h3>
          <div className="text-sm">
            <EditableText placeholder={c.describe} aria-label={c.describe} />
          </div>
          <Row>
            <Rating defaultValue={4} aria-label={c.ratingLabel} />
            <Rating size="sm" value={3} readOnly aria-label={c.ratingLabel} />
            <Rating size="sm" value={2} disabled aria-label={c.ratingLabel} />
          </Row>
        </div>
      </Section>

      <Section id="files" title={c.sections.files}>
        <Field className="max-w-md">
          <FieldLabel>{c.upload.label}</FieldLabel>
          <FileUpload multiple>
            <FileUploadDropzone />
          </FileUpload>
        </Field>
      </Section>

      <Section id="color" title={c.sections.color}>
        <Row>
          <ColorPicker defaultValue="#3b82f6">
            <ColorPickerTrigger aria-label={c.color} />
            <ColorPickerContent />
          </ColorPicker>
          <ColorSwatches defaultValue="0" aria-label={c.color}>
            {c.accents.map((name, i) => (
              <ColorSwatch key={i} value={String(i)} color={ACCENTS[i]} aria-label={name} />
            ))}
          </ColorSwatches>
        </Row>
      </Section>

      <Section id="dates" title={c.sections.dates}>
        <FieldGroup className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="st-date">{c.date}</FieldLabel>
            <DatePicker id="st-date" defaultValue="2026-12-09" />
          </Field>
          <Field>
            <FieldLabel htmlFor="st-range">{c.period}</FieldLabel>
            <DatePicker id="st-range" mode="range" defaultValue={{ from: "2026-11-01", to: "2026-11-16" }} />
          </Field>
          <Field>
            <FieldLabel htmlFor="st-time">{c.time}</FieldLabel>
            <DatePicker id="st-time" mode="time" defaultValue="21:45" />
          </Field>
          <Field data-disabled>
            <FieldLabel htmlFor="st-at">{c.at}</FieldLabel>
            <DatePicker id="st-at" mode="datetime" disabled />
          </Field>
        </FieldGroup>
      </Section>

      <Section id="open" title={c.sections.open} frame height={520}>
        <div className="flex flex-wrap items-start gap-6">
          <div className="w-64">
            <DatePicker mode="datetime" aria-label={c.at} defaultValue="2026-12-09T21:45" defaultOpen minuteStep={5} />
          </div>
          <TimeWheels defaultValue="21:45" className="bg-popover ml-auto rounded-lg border p-2" />
        </div>
      </Section>
    </StressPage>
  )
}

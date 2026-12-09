import { ArrowUpIcon, FolderIcon, KeyRoundIcon, PaperclipIcon, SearchIcon } from "lucide-react"
import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
  RadioGroup,
  RadioGroupItem,
  Slider,
  Switch,
  Textarea,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Forms", zh: "表单" },
  covers: ["input", "textarea", "input-group", "field", "switch", "checkbox", "radio-group", "slider"],
}

const normal = {
  en: {
    sections: {
      text: "Text fields",
      groups: "Input groups",
      choices: "Switches, checkboxes and radios",
      sliders: "Sliders",
    },
    name: { label: "Machine name", value: "build-box-02", description: "Shown in the session list." },
    dir: { label: "Working directory", value: "~/Developer/penguin-harness", description: "Agents start here." },
    key: { label: "API key", value: "sk-ant-api03-…f3a9", error: "This key was revoked. Paste a new one." },
    email: { label: "Notify", placeholder: "you@example.com", error: "Enter an email address." },
    prompt: {
      label: "System prompt",
      value: "Prefer small commits. Ask before touching files outside the project.",
      description: "Added to every new session in this project.",
    },
    disabled: { label: "Model", value: "Claude Opus 5.5", description: "Set by your organization." },
    search: { placeholder: "Search sessions…", results: "12 results" },
    url: { label: "Gateway URL", prefix: "https://", value: "penguin.ooo", suffix: ".com" },
    composer: { placeholder: "Ask the agent to change something…", attach: "Attach", send: "Send", hint: "⌘↵ to send" },
    permissions: {
      legend: "Permissions",
      description: "What agents may do without asking.",
      items: [
        { label: "Read files in the project", description: "Always allowed.", on: true },
        { label: "Run shell commands", description: "Asks before each command.", on: false },
        { label: "Use the network", description: "Fetch pages and call APIs.", on: true },
      ],
    },
    checks: {
      legend: "Notify me when",
      items: ["A session needs approval", "A session finishes", "A machine goes offline"],
      invalid: "Choose at least one.",
    },
    radios: {
      legend: "Approval mode",
      items: [
        { value: "ask", label: "Ask every time", description: "Each tool call waits for you." },
        { value: "edits", label: "Allow edits", description: "File edits run; commands still ask." },
        { value: "all", label: "Allow everything", description: "Only for trusted, sandboxed machines." },
      ],
    },
    sliders: [
      { label: "Temperature", value: [0.7], min: 0, max: 1, step: 0.1, unit: "" },
      { label: "Max output tokens", value: [8000], min: 0, max: 64000, step: 1000, unit: " tokens" },
      { label: "Budget range", value: [20, 80], min: 0, max: 100, step: 5, unit: " USD" },
    ],
  },
  zh: {
    sections: { text: "文本输入", groups: "输入组", choices: "开关、复选框和单选", sliders: "滑块" },
    name: { label: "机器名称", value: "build-box-02", description: "显示在会话列表中。" },
    dir: { label: "工作目录", value: "~/Developer/penguin-harness", description: "Agent 从这里开始工作。" },
    key: { label: "API 密钥", value: "sk-ant-api03-…f3a9", error: "此密钥已被吊销，请粘贴新的密钥。" },
    email: { label: "通知邮箱", placeholder: "you@example.com", error: "请输入邮箱地址。" },
    prompt: {
      label: "系统提示词",
      value: "尽量小步提交。修改项目以外的文件前先询问。",
      description: "会添加到此项目的每个新会话。",
    },
    disabled: { label: "模型", value: "Claude Opus 5.5", description: "由你的组织设置。" },
    search: { placeholder: "搜索会话…", results: "12 条结果" },
    url: { label: "网关地址", prefix: "https://", value: "penguin.ooo", suffix: ".com" },
    composer: { placeholder: "让 Agent 修改点什么…", attach: "附件", send: "发送", hint: "⌘↵ 发送" },
    permissions: {
      legend: "权限",
      description: "Agent 无需询问即可执行的操作。",
      items: [
        { label: "读取项目中的文件", description: "始终允许。", on: true },
        { label: "运行 Shell 命令", description: "每条命令运行前都会询问。", on: false },
        { label: "访问网络", description: "抓取网页和调用 API。", on: true },
      ],
    },
    checks: {
      legend: "在以下情况通知我",
      items: ["会话需要批准", "会话已完成", "机器离线"],
      invalid: "请至少选择一项。",
    },
    radios: {
      legend: "批准模式",
      items: [
        { value: "ask", label: "每次都询问", description: "每个工具调用都等你批准。" },
        { value: "edits", label: "允许编辑", description: "文件编辑直接执行，命令仍会询问。" },
        { value: "all", label: "全部允许", description: "仅用于可信且有沙箱的机器。" },
      ],
    },
    sliders: [
      { label: "温度", value: [0.7], min: 0, max: 1, step: 0.1, unit: "" },
      { label: "最大输出 Token", value: [8000], min: 0, max: 64000, step: 1000, unit: " Token" },
      { label: "预算范围", value: [20, 80], min: 0, max: 100, step: 5, unit: " 美元" },
    ],
  },
}

type Copy = (typeof normal)["en"]

const PATH =
  "/Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo/packages/agent-runtime/src/tools/shell/__fixtures__"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const KEY = "sk-ant-api03-Zx9Qm2LrT7vYp4KcW8sNfJ3hB6dG1aE5uR0oI9yM2tV7xC4zP8qL6nS3wD1eF5gH-AbCdEfGh"

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    name: { label: "Machine name", value: "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4", description: "" },
    dir: { label: "Working directory (where every new session in this project starts, unless the session overrides it)", value: PATH, description: `Resolved to ${PATH}/node_modules/.pnpm/@base-ui+react@1.6.0` },
    key: { label: "API key", value: KEY, error: `This key was revoked by ${EMAIL} on 2026-12-09 at 03:14 UTC. Paste a new one or ask your organization admin to issue one.` },
    email: { label: "E", placeholder: EMAIL, error: `${EMAIL}m is not a valid address: the domain has no MX record.` },
    prompt: {
      label: "System prompt",
      value: `Prefer small commits 🙏. Never run rm -rf. Always use ${PATH} as the root.\n\nRun pnpm --filter @prismshadow/penguin-kit test before every commit and paste the summary. 用中文回复评论，但代码注释保持英文。`,
      description: "",
    },
    disabled: { label: "Model", value: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context", description: "Set by Northwind Industries Holdings (EMEA, APAC and Americas) on 2026-12-09." },
    search: { placeholder: "Search 1,234,567 sessions by title, branch, machine or model…", results: "1,234,567 results" },
    url: { label: "Gateway URL", prefix: "https://", value: "northwind-industries-holdings-agent-gateway.internal.example.com/v1/sessions", suffix: ".example.com" },
    composer: { placeholder: "Refactor every settings form in packages/web to use the new Field component and keep the tests green…", attach: "Attach a file or folder", send: "Send", hint: "⌘↵ to send, ⇧↵ for a new line" },
    permissions: {
      legend: "Permissions for agents running on gpu-runner-eu-central-1-spot-instance-7f3a9c",
      description: "",
      items: [
        { label: `Read files under ${PATH}`, description: "", on: true },
        { label: "Run", description: "Asks before each command, including pnpm, git push --force-with-lease and docker compose up --build --remove-orphans.", on: false },
        { label: "🌐 Use the network", description: `Only ${EMAIL.split("@")[1]} and api.anthropic.com.`, on: true },
      ],
    },
    checks: {
      legend: "Notify me",
      items: ["A session needs approval from me or anyone in the Northwind Industries Holdings security review group", "✓", `A machine goes offline (${EMAIL})`],
      invalid: "Choose at least one of the 3 options, or turn notifications off for this workspace in Settings → Notifications.",
    },
    radios: {
      legend: "Approval mode",
      items: [
        { value: "ask", label: "Ask", description: "" },
        { value: "edits", label: "Allow edits to files under packages/kit/src/components without asking, but ask before any shell command", description: PATH },
        { value: "all", label: "🚨 Allow everything", description: "Only for trusted, sandboxed machines. Agents can push, deploy and spend up to 1,234,567 tokens per session." },
      ],
    },
    sliders: [
      { label: "T", value: [0], min: 0, max: 1, step: 0.1, unit: "" },
      { label: "Maximum output tokens per tool call across every session in this workspace", value: [1234567], min: 0, max: 1234567, step: 1, unit: " tokens" },
      { label: "Budget range", value: [0, 0], min: 0, max: 100, step: 5, unit: " USD" },
    ],
  },
  zh: {
    ...normal.zh,
    name: { label: "机器名称", value: "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4", description: "" },
    dir: { label: "工作目录（此项目中每个新会话的起点，除非会话自己另行指定）", value: PATH, description: `解析为 ${PATH}/node_modules/.pnpm/@base-ui+react@1.6.0` },
    key: { label: "API 密钥", value: KEY, error: `此密钥已于 2026-12-09 03:14 UTC 被 ${EMAIL} 吊销。请粘贴新的密钥，或请组织管理员重新签发。` },
    email: { label: "邮", placeholder: EMAIL, error: `${EMAIL}m 不是有效地址：该域名没有 MX 记录。` },
    prompt: {
      label: "系统提示词",
      value: `尽量小步提交🙏。绝不运行 rm -rf。始终以 ${PATH} 为根目录。\n\n每次提交前先运行 pnpm --filter @prismshadow/penguin-kit test 并贴出摘要。Reply to review comments in English.`,
      description: "",
    },
    disabled: { label: "模型", value: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context", description: "由 Northwind Industries Holdings（欧洲、亚太和美洲区）于 2026-12-09 设置。" },
    search: { placeholder: "按标题、分支、机器或模型搜索 1,234,567 个会话…", results: "1,234,567 条结果" },
    url: { label: "网关地址", prefix: "https://", value: "northwind-industries-holdings-agent-gateway.internal.example.com/v1/sessions", suffix: ".example.com" },
    composer: { placeholder: "把 packages/web 里的所有设置表单改成新的 Field 组件，并保证测试全部通过…", attach: "添加文件或文件夹", send: "发送", hint: "⌘↵ 发送，⇧↵ 换行" },
    permissions: {
      legend: "在 gpu-runner-eu-central-1-spot-instance-7f3a9c 上运行的 Agent 的权限",
      description: "",
      items: [
        { label: `读取 ${PATH} 下的文件`, description: "", on: true },
        { label: "跑", description: "每条命令运行前都会询问，包括 pnpm、git push --force-with-lease 和 docker compose up --build --remove-orphans。", on: false },
        { label: "🌐 访问网络", description: `仅限 ${EMAIL.split("@")[1]} 和 api.anthropic.com。`, on: true },
      ],
    },
    checks: {
      legend: "通知我",
      items: ["会话需要我或 Northwind Industries Holdings 安全审查组中任何人批准时", "✓", `机器离线时（${EMAIL}）`],
      invalid: "请在 3 个选项中至少选择一项，或在「设置 → 通知」中关闭此工作区的通知。",
    },
    radios: {
      legend: "批准模式",
      items: [
        { value: "ask", label: "问", description: "" },
        { value: "edits", label: "允许直接编辑 packages/kit/src/components 下的文件，但运行任何 Shell 命令前都要询问", description: PATH },
        { value: "all", label: "🚨 全部允许", description: "仅用于可信且有沙箱的机器。Agent 可以推送、部署，并在每个会话中消耗多达 1,234,567 个 Token。" },
      ],
    },
    sliders: [
      { label: "温", value: [0], min: 0, max: 1, step: 0.1, unit: "" },
      { label: "此工作区所有会话中每次工具调用的最大输出 Token 数", value: [1234567], min: 0, max: 1234567, step: 1, unit: " Token" },
      { label: "预算范围", value: [0, 0], min: 0, max: 100, step: 5, unit: " 美元" },
    ],
  },
}

export default function FormsStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  const fmt = useFormat()
  const desc = (d: string) => (d ? <FieldDescription>{d}</FieldDescription> : null)
  return (
    <StressPage name="forms" meta={meta}>
      <Section id="text" title={c.sections.text}>
        <FieldGroup className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="s-name">{c.name.label}</FieldLabel>
            <Input id="s-name" defaultValue={c.name.value} />
            {desc(c.name.description)}
          </Field>
          <Field>
            <FieldLabel htmlFor="s-dir">{c.dir.label}</FieldLabel>
            <Input id="s-dir" defaultValue={c.dir.value} className="font-mono" />
            {desc(c.dir.description)}
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="s-key">{c.key.label}</FieldLabel>
            <Input id="s-key" type="text" defaultValue={c.key.value} aria-invalid className="font-mono" />
            <FieldError>{c.key.error}</FieldError>
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="s-email">{c.email.label}</FieldLabel>
            <Input id="s-email" type="email" placeholder={c.email.placeholder} aria-invalid />
            <FieldError>{c.email.error}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="s-prompt">{c.prompt.label}</FieldLabel>
            <Textarea id="s-prompt" defaultValue={c.prompt.value} />
            {desc(c.prompt.description)}
          </Field>
          <Field data-disabled>
            <FieldLabel htmlFor="s-model">{c.disabled.label}</FieldLabel>
            <Input id="s-model" defaultValue={c.disabled.value} disabled />
            {desc(c.disabled.description)}
          </Field>
        </FieldGroup>
      </Section>

      <Section id="groups" title={c.sections.groups}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-4">
            <InputGroup>
              <InputGroupInput placeholder={c.search.placeholder} />
              <InputGroupAddon>
                <SearchIcon />
              </InputGroupAddon>
              <InputGroupAddon align="inline-end">{c.search.results}</InputGroupAddon>
            </InputGroup>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>{c.url.prefix}</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput aria-label={c.url.label} defaultValue={c.url.value} />
              <InputGroupAddon align="inline-end">
                <InputGroupText>{c.url.suffix}</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <InputGroup>
              <InputGroupAddon>
                <KeyRoundIcon />
              </InputGroupAddon>
              <InputGroupInput aria-label={c.key.label} defaultValue={c.key.value} aria-invalid className="font-mono" />
            </InputGroup>
            <InputGroup>
              <InputGroupAddon>
                <FolderIcon />
              </InputGroupAddon>
              <InputGroupInput aria-label={c.dir.label} defaultValue={c.dir.value} disabled />
            </InputGroup>
          </div>
          <InputGroup>
            <InputGroupTextarea placeholder={c.composer.placeholder} defaultValue={c.prompt.value} />
            <InputGroupAddon align="block-end">
              <InputGroupButton variant="ghost" size="sm">
                <PaperclipIcon />
                {c.composer.attach}
              </InputGroupButton>
              <InputGroupText className="ml-auto max-sm:hidden">{c.composer.hint}</InputGroupText>
              <InputGroupButton variant="default" size="icon-sm" className="max-sm:ml-auto" aria-label={c.composer.send}>
                <ArrowUpIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </div>
      </Section>

      <Section id="choices" title={c.sections.choices}>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <FieldSet>
            <FieldLegend>{c.permissions.legend}</FieldLegend>
            {desc(c.permissions.description)}
            <FieldGroup>
              {c.permissions.items.map((p, i) => (
                <Field key={i} orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor={`s-perm-${i}`}>{p.label}</FieldLabel>
                    {desc(p.description)}
                  </FieldContent>
                  <Switch id={`s-perm-${i}`} defaultChecked={p.on} disabled={i === 0} />
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
          <FieldSet data-invalid>
            <FieldLegend variant="label">{c.checks.legend}</FieldLegend>
            <FieldGroup className="gap-3">
              {c.checks.items.map((label, i) => (
                <Field key={i} orientation="horizontal" data-invalid>
                  <Checkbox id={`s-check-${i}`} aria-invalid />
                  <FieldLabel htmlFor={`s-check-${i}`} className="font-normal">
                    {label}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
            <FieldError>{c.checks.invalid}</FieldError>
          </FieldSet>
          <FieldSet>
            <FieldLegend variant="label">{c.radios.legend}</FieldLegend>
            <RadioGroup defaultValue="edits">
              {c.radios.items.map((r) => (
                <Field key={r.value} orientation="horizontal">
                  <RadioGroupItem value={r.value} id={`s-radio-${r.value}`} disabled={r.value === "all"} />
                  <FieldContent>
                    <FieldLabel htmlFor={`s-radio-${r.value}`}>{r.label}</FieldLabel>
                    {desc(r.description)}
                  </FieldContent>
                </Field>
              ))}
            </RadioGroup>
          </FieldSet>
        </div>
        <FieldSeparator className="my-6" />
        <div className="flex flex-wrap items-center gap-6">
          <Field orientation="horizontal" className="w-auto">
            <Checkbox id="s-check-on" defaultChecked />
            <FieldLabel htmlFor="s-check-on">{c.checks.items[0]}</FieldLabel>
          </Field>
          <Field orientation="horizontal" className="w-auto" data-disabled>
            <Checkbox id="s-check-dis" defaultChecked disabled />
            <FieldLabel htmlFor="s-check-dis">{c.checks.items[1]}</FieldLabel>
          </Field>
          <Switch size="sm" defaultChecked aria-label={c.permissions.items[2].label} />
          <Switch aria-label={c.permissions.items[1].label} />
        </div>
      </Section>

      <Section id="sliders" title={c.sections.sliders}>
        <FieldGroup className="max-w-md">
          {c.sliders.map((s, i) => (
            <Field key={i}>
              <div className="flex items-baseline justify-between gap-3">
                <FieldLabel>{s.label}</FieldLabel>
                <span className="text-muted-foreground shrink-0 text-sm">
                  {s.value.map((v) => fmt(v) + s.unit).join(" – ")}
                </span>
              </div>
              <Slider defaultValue={s.value} min={s.min} max={s.max} step={s.step} aria-label={s.label} disabled={i === 2 && s.value[1] === 0} />
            </Field>
          ))}
        </FieldGroup>
      </Section>
    </StressPage>
  )
}

import { FileDiffIcon, FilePenIcon, FilePlusIcon, SearchIcon, ShareIcon } from "lucide-react"
import {
  Button,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemHint,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationDescription,
  ConfirmationRequest,
  ConfirmationTitle,
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextItem,
  ContextTrigger,
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorLogo,
  ModelSelectorName,
  ModelSelectorTrigger,
  Plan,
  PlanContent,
  PlanProgress,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
  PlanAction,
  PlanHeader,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputMicrophoneMeter,
  PromptInputSpeechButton,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentChipTag,
  Suggestion,
  Suggestions,
  Tool,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolInput,
  ToolOutput,
  ToolTitle,
  Trace,
  type PlanStepStatus,
} from "@prismshadow/penguin-kit"

import { brandMark } from "../site/brand-mark"

import { Row, Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Chat and agent", zh: "对话与 Agent" },
  covers: [
    "prompt-input",
    "model-selector",
    "context",
    "reasoning",
    "tool",
    "confirmation",
    "plan",
    "suggestions",
    "subagent-chip",
    "changes",
    "chat-header",
  ],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const PATH =
  "packages/agent-runtime/src/tools/shell/__fixtures__/northwind-industries-holdings/very/deep/directory/structure/output-snapshot.test.ts"
const LONG_COMMAND = `pnpm --filter @northwind/agent-runtime exec vitest run --reporter=verbose --coverage --coverage.reporter=lcov ${PATH}`

type Copy = {
  sections: Record<
    "composer" | "composerBusy" | "models" | "context" | "trace" | "confirmation" | "plan" | "suggestions" | "subagents" | "changes" | "header",
    string
  >
  placeholder: string
  draft: string
  files: { name: string; size: number }[]
  model: string
  models: { provider: string; names: string[] }[]
  context: { used: number | undefined; max: number }[]
  contextRows: [string, number][]
  thinking: { title?: string; text: string; duration: number }
  tools: { title: string; description?: string; state: "output-available" | "input-available" | "output-error"; error?: string }[]
  confirmTitle: string
  confirmReason: string
  command: string
  allow: string
  deny: string
  planTitle: string
  runPlan: string
  steps: { title: string; status: PlanStepStatus }[]
  suggestions: string[]
  subagents: { name: string; tag: string; description?: string; status: "running" | "waiting" | "done" | "error" }[]
  changesTitle: string
  changes: { path: string; add: number; del: number }[]
  preview: string
  headerTitle: string
  headerDescription: string
}

const normal: Record<"en" | "zh", Copy> = {
  en: {
    sections: {
      composer: "Prompt input",
      composerBusy: "Prompt input while recording and streaming",
      models: "Model selector, open",
      context: "Context usage",
      trace: "Reasoning and tool calls",
      confirmation: "Confirmation",
      plan: "Plan",
      suggestions: "Suggestions",
      subagents: "Subagents",
      changes: "Changes",
      header: "Chat header",
    },
    placeholder: "Ask the agent to change your code...",
    draft: "Rename the settings route to preferences and update every link to it.",
    files: [
      { name: "release-notes.md", size: 1_840 },
      { name: "screenshot.png", size: 482_000 },
    ],
    model: "Claude Opus 5.5",
    models: [
      { provider: "Anthropic", names: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"] },
      { provider: "OpenAI", names: ["GPT-5", "GPT-5 mini"] },
    ],
    context: [
      { used: 42_000, max: 200_000 },
      { used: 171_000, max: 200_000 },
      { used: 196_000, max: 200_000 },
      { used: undefined, max: 200_000 },
    ],
    contextRows: [
      ["Messages", 31_200],
      ["Tool results", 9_800],
      ["System prompt", 1_600],
    ],
    thinking: { text: "The dev script runs next dev with no flags, so the port comes from the environment.", duration: 12 },
    tools: [
      { title: "Ran git status --short", description: "0.4s", state: "output-available" },
      { title: "Running pnpm test", description: "12s", state: "input-available" },
      { title: "Read app/settings/page.tsx", state: "output-error", error: "ENOENT: no such file or directory" },
    ],
    confirmTitle: "Allow the agent to push to origin/main?",
    confirmReason: "The project asks before any push, whatever the session’s approval mode.",
    command: "git push origin main",
    allow: "Allow once",
    deny: "Deny",
    planTitle: "Plan: migrate to Base UI",
    runPlan: "Run",
    steps: [
      { title: "Install @base-ui/react", status: "done" },
      { title: "Rename asChild to render", status: "running" },
      { title: "Run the type checker", status: "pending" },
    ],
    suggestions: ["Add a dark mode toggle", "Fix the failing build", "Write tests for the form", "Find unused dependencies"],
    subagents: [
      { name: "Researcher", tag: "a3f9", description: "Reading scripts/optimize-images.ts", status: "running" },
      { name: "Fixer", tag: "7c21", description: "Waiting for approval", status: "waiting" },
      { name: "Test runner", tag: "e04b", status: "done" },
    ],
    changesTitle: "4 files changed",
    changes: [
      { path: "app/api/chat/route.ts", add: 24, del: 6 },
      { path: "components/chat/prompt-input.tsx", add: 112, del: 0 },
      { path: "lib/models.ts", add: 3, del: 1 },
      { path: "README.md", add: 8, del: 2 },
    ],
    preview: "Preview",
    headerTitle: "Fix flaky e2e in session list",
    headerDescription: "Claude Opus 5.5 on build-box-02",
  },
  zh: {
    sections: {
      composer: "输入框",
      composerBusy: "录音中与生成中的输入框",
      models: "模型选择器（展开）",
      context: "上下文用量",
      trace: "思考与工具调用",
      confirmation: "确认",
      plan: "计划",
      suggestions: "建议",
      subagents: "子 Agent",
      changes: "改动",
      header: "对话标题栏",
    },
    placeholder: "让 Agent 修改你的代码…",
    draft: "把 settings 路由改名为 preferences，并更新所有指向它的链接。",
    files: [
      { name: "发布说明.md", size: 1_840 },
      { name: "截图.png", size: 482_000 },
    ],
    model: "Claude Opus 5.5",
    models: [
      { provider: "Anthropic", names: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"] },
      { provider: "深度求索", names: ["DeepSeek V3.2", "DeepSeek R1"] },
    ],
    context: [
      { used: 42_000, max: 200_000 },
      { used: 171_000, max: 200_000 },
      { used: 196_000, max: 200_000 },
      { used: undefined, max: 200_000 },
    ],
    contextRows: [
      ["消息", 31_200],
      ["工具结果", 9_800],
      ["系统提示词", 1_600],
    ],
    thinking: { text: "dev 脚本直接运行 next dev，没有参数，所以端口来自环境变量。", duration: 12 },
    tools: [
      { title: "运行了 git status --short", description: "0.4 秒", state: "output-available" },
      { title: "正在运行 pnpm test", description: "12 秒", state: "input-available" },
      { title: "读取 app/settings/page.tsx", state: "output-error", error: "ENOENT：文件或目录不存在" },
    ],
    confirmTitle: "允许 Agent 推送到 origin/main 吗？",
    confirmReason: "无论会话的审批模式如何，这个项目在推送前都会询问。",
    command: "git push origin main",
    allow: "仅本次允许",
    deny: "拒绝",
    planTitle: "计划：迁移到 Base UI",
    runPlan: "执行",
    steps: [
      { title: "安装 @base-ui/react", status: "done" },
      { title: "把 asChild 改成 render", status: "running" },
      { title: "运行类型检查", status: "pending" },
    ],
    suggestions: ["添加深色模式开关", "修复构建失败", "为表单写测试", "找出没用到的依赖"],
    subagents: [
      { name: "调研员", tag: "a3f9", description: "正在阅读 scripts/optimize-images.ts", status: "running" },
      { name: "修复员", tag: "7c21", description: "等待批准", status: "waiting" },
      { name: "测试员", tag: "e04b", status: "done" },
    ],
    changesTitle: "改动了 4 个文件",
    changes: [
      { path: "app/api/chat/route.ts", add: 24, del: 6 },
      { path: "components/chat/prompt-input.tsx", add: 112, del: 0 },
      { path: "lib/models.ts", add: 3, del: 1 },
      { path: "README.md", add: 8, del: 2 },
    ],
    preview: "预览",
    headerTitle: "修复会话列表里时好时坏的端到端测试",
    headerDescription: "Claude Opus 5.5，运行在 build-box-02",
  },
}

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    draft: `Run ${LONG_COMMAND} and tell me why ${PATH} keeps failing on ${LONG_MACHINE} but never locally. ${"Also check the retries. ".repeat(12)}`,
    files: [
      { name: "northwind-industries-holdings-quarterly-agent-runtime-incident-report-2026-q4-final-v3.md", size: 1_234_567_890 },
      { name: "a", size: 0 },
      { name: "🐧.png", size: 12 },
    ],
    model: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context",
    models: [
      { provider: "Northwind Industries Holdings self-hosted gateway (EMEA)", names: ["claude-opus-5-5-20261201-preview-extended-thinking-1m-context", "x"] },
    ],
    context: [
      { used: 0, max: 200_000 },
      { used: 999_999_999, max: 1_000_000_000 },
      { used: 1_200_000, max: 200_000 },
      { used: undefined, max: 0 },
    ],
    contextRows: [
      ["Messages, including cached system prompt and every tool result from 1,234 turns", 123_456_789],
      ["T", 0],
    ],
    thinking: { text: `${PATH} ${"The cache key includes the commit hash, so every deploy misses. ".repeat(6)}`, duration: 7_384 },
    tools: [
      { title: `Ran ${LONG_COMMAND}`, description: "1h 23m", state: "output-available" },
      { title: "R", state: "input-available" },
      { title: `Read ${PATH}`, state: "output-error", error: `EACCES: permission denied, open '${PATH}'` },
    ],
    confirmTitle: `Allow the agent to run this command on ${LONG_MACHINE}?`,
    confirmReason: "Northwind Industries Holdings requires approval for every command that touches production, whatever the session’s approval mode or the agent’s own permissions.",
    command: LONG_COMMAND,
    allow: "Allow once for this session on this machine",
    deny: "Deny",
    planTitle: `Plan: ${"migrate every settings form to the new Field component ".repeat(2)}`,
    runPlan: "Run every step without asking",
    steps: [
      { title: PATH, status: "done" },
      { title: "x", status: "error" },
      { title: "⚠️ Run the type checker across all 1,234 packages in the monorepo, then fix what it reports", status: "running" },
    ],
    suggestions: [`Fix ${PATH}`, "?", "Write tests for every form in packages/web, including the settings and onboarding flows"],
    subagents: [
      { name: "Northwind Industries Holdings release-notes and changelog researcher", tag: "a3f9c2b8e1d4", description: `Reading ${PATH}`, status: "running" },
      { name: "F", tag: "7", status: "waiting" },
      { name: "🐧", tag: "e04b", description: "", status: "error" },
    ],
    changesTitle: "1,234 files changed",
    changes: [
      { path: PATH, add: 123_456, del: 98_765 },
      { path: "a", add: 0, del: 0 },
      { path: "no-directory-but-a-very-long-file-name-that-cannot-break-anywhere-at-all.tsx", add: 1, del: 0 },
      { path: "README.md", add: 8, del: 2 },
      { path: "package.json", add: 1, del: 1 },
    ],
    headerTitle: `Refactor every settings form in packages/web to use the new Field component on ${LONG_MACHINE}`,
    headerDescription: `claude-opus-5-5-20261201-preview-extended-thinking-1m-context on ${LONG_MACHINE}`,
  },
  zh: {
    ...normal.zh,
    draft: `运行 ${LONG_COMMAND}，告诉我为什么 ${PATH} 在 ${LONG_MACHINE} 上总是失败，本地却从不失败。${"顺便检查一下重试。".repeat(12)}`,
    files: [
      { name: "西北工业控股集团 Agent 运行时第四季度事故报告最终版第三稿-northwind-2026-q4.md", size: 1_234_567_890 },
      { name: "甲", size: 0 },
      { name: "🐧.png", size: 12 },
    ],
    model: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context",
    models: [
      { provider: "西北工业控股集团自建网关（欧洲、中东和非洲区）", names: ["claude-opus-5-5-20261201-preview-extended-thinking-1m-context", "甲"] },
    ],
    context: worstContext(),
    contextRows: [
      ["消息，包括缓存的系统提示词和 1,234 轮里的每一个工具结果", 123_456_789],
      ["工", 0],
    ],
    thinking: { text: `${PATH} ${"缓存键里包含提交哈希，所以每次部署都不命中缓存。".repeat(6)}`, duration: 7_384 },
    tools: [
      { title: `运行了 ${LONG_COMMAND}`, description: "1 小时 23 分", state: "output-available" },
      { title: "读", state: "input-available" },
      { title: `读取 ${PATH}`, state: "output-error", error: `EACCES: permission denied, open '${PATH}'` },
    ],
    confirmTitle: `允许 Agent 在 ${LONG_MACHINE} 上运行这条命令吗？`,
    confirmReason: "西北工业控股集团要求所有触及生产环境的命令都必须经过批准，无论会话的审批模式或 Agent 自己的权限如何。",
    command: LONG_COMMAND,
    allow: "仅本次允许（在这台机器上，本会话内）",
    deny: "拒绝",
    planTitle: `计划：${"把所有设置表单迁移到新的 Field 组件，".repeat(3)}`,
    runPlan: "不再询问，执行所有步骤",
    steps: [
      { title: PATH, status: "done" },
      { title: "改", status: "error" },
      { title: "⚠️ 对单体仓库里全部 1,234 个包运行类型检查，然后修复报出的问题", status: "running" },
    ],
    suggestions: [`修复 ${PATH}`, "？", "为 packages/web 里的每个表单写测试，包括设置和新手引导流程"],
    subagents: [
      { name: "西北工业控股集团发布说明与更新日志调研员", tag: "a3f9c2b8e1d4", description: `正在阅读 ${PATH}`, status: "running" },
      { name: "修", tag: "7", status: "waiting" },
      { name: "🐧", tag: "e04b", description: "", status: "error" },
    ],
    changesTitle: "改动了 1,234 个文件",
    changes: worstChanges(),
    headerTitle: `在 ${LONG_MACHINE} 上把 packages/web 里的所有设置表单改成新的 Field 组件`,
    headerDescription: `claude-opus-5-5-20261201-preview-extended-thinking-1m-context，运行在 ${LONG_MACHINE}`,
  },
}

function worstContext() {
  return [
    { used: 0, max: 200_000 },
    { used: 999_999_999, max: 1_000_000_000 },
    { used: 1_200_000, max: 200_000 },
    { used: undefined, max: 0 },
  ]
}

function worstChanges() {
  return [
    { path: PATH, add: 123_456, del: 98_765 },
    { path: "甲", add: 0, del: 0 },
    { path: "没有目录但文件名非常非常长而且中间完全没有可以断开的地方的组件文件.tsx", add: 1, del: 0 },
    { path: "README.md", add: 8, del: 2 },
    { path: "package.json", add: 1, del: 1 },
  ]
}

function filesOf(copy: Copy) {
  return copy.files.map((f) => new File([new Uint8Array(Math.min(f.size, 64))], f.name, { type: "text/plain" }))
}

function Composer({ c, recording }: { c: Copy; recording?: boolean }) {
  return (
    <PromptInput defaultFiles={recording ? undefined : filesOf(c)}>
      <PromptInputHeader>
        <PromptInputAttachments />
      </PromptInputHeader>
      <PromptInputBody>
        <PromptInputTextarea placeholder={c.placeholder} defaultValue={c.draft} />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          {recording ? (
            <PromptInputMicrophoneMeter levels={[4, 30, 62, 18, 80, 44, 10, 56, 72, 26, 38, 64]} seconds={83} />
          ) : (
            <>
              <PromptInputActionMenu>
                <PromptInputActionMenuTrigger />
                <PromptInputActionMenuContent>
                  <PromptInputActionAddAttachments />
                </PromptInputActionMenuContent>
              </PromptInputActionMenu>
              <ModelSelector>
                <ModelSelectorTrigger>
                  <ModelSelectorLogo provider={c.models[0].provider}>{brandMark(c.models[0].provider)}</ModelSelectorLogo>
                  <ModelSelectorName>{c.model}</ModelSelectorName>
                </ModelSelectorTrigger>
              </ModelSelector>
            </>
          )}
        </PromptInputTools>
        <Context usedTokens={c.context[0].used} maxTokens={c.context[0].max}>
          <ContextTrigger />
        </Context>
        <PromptInputSpeechButton status={recording ? "recording" : "idle"} />
        <PromptInputSubmit status={recording ? "streaming" : "ready"} onStop={() => {}} />
      </PromptInputFooter>
    </PromptInput>
  )
}

export default function ChatStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="chat" meta={meta}>
      <Section id="composer" title={c.sections.composer}>
        <div className="flex max-w-2xl flex-col gap-4">
          <Composer c={c} />
        </div>
      </Section>
      <Section id="composer-busy" title={c.sections.composerBusy}>
        <div className="flex max-w-2xl flex-col gap-4">
          <Composer c={c} recording />
        </div>
      </Section>
      <Section id="models" title={c.sections.models} frame height={460}>
        <ModelSelector defaultOpen defaultValue={`${c.models[0].provider}-0`}>
          <ModelSelectorTrigger variant="outline">
            <ModelSelectorLogo provider={c.models[0].provider}>{brandMark(c.models[0].provider)}</ModelSelectorLogo>
            <ModelSelectorName>{c.model}</ModelSelectorName>
          </ModelSelectorTrigger>
          <ModelSelectorContent side="bottom">
            <ModelSelectorInput />
            <ModelSelectorList>
              <ModelSelectorEmpty />
              {c.models.map((group) => (
                <ModelSelectorGroup key={group.provider} heading={group.provider}>
                  {group.names.map((name, i) => (
                    <ModelSelectorItem key={name} value={`${group.provider}-${i}`} keywords={[name]}>
                      <ModelSelectorLogo provider={group.provider}>{brandMark(group.provider)}</ModelSelectorLogo>
                      <ModelSelectorName>{name}</ModelSelectorName>
                    </ModelSelectorItem>
                  ))}
                </ModelSelectorGroup>
              ))}
            </ModelSelectorList>
          </ModelSelectorContent>
        </ModelSelector>
      </Section>
      <Section id="context" title={c.sections.context} frame height={340}>
        <div className="flex flex-wrap items-end gap-4 pt-52">
          {c.context.map((reading, i) => (
            <Context key={i} usedTokens={reading.used} maxTokens={reading.max} defaultOpen={i === 1}>
              <ContextTrigger />
              <ContextContent>
                <ContextContentHeader />
                <ContextContentBody>
                  {c.contextRows.map(([label, value]) => (
                    <ContextItem key={label} value={value}>
                      {label}
                    </ContextItem>
                  ))}
                </ContextContentBody>
              </ContextContent>
            </Context>
          ))}
        </div>
      </Section>
      <Section id="trace" title={c.sections.trace}>
        <Trace className="max-w-xl">
          <Reasoning duration={c.thinking.duration} defaultOpen>
            <ReasoningTrigger />
            <ReasoningContent>{c.thinking.text}</ReasoningContent>
          </Reasoning>
          <Tool>
            <ToolHeader type="tool-web_search" state="input-available" />
          </Tool>
          {c.tools.map((tool) => (
            <Tool key={tool.title} state={tool.state} defaultOpen={tool.state === "output-error"}>
              <ToolHeader>
                <ToolTitle>{tool.title}</ToolTitle>
                {tool.description && <ToolDescription>{tool.description}</ToolDescription>}
              </ToolHeader>
              <ToolContent>
                <ToolInput input={{ command: c.command }} />
                <ToolOutput errorText={tool.error} />
              </ToolContent>
            </Tool>
          ))}
        </Trace>
      </Section>
      <Section id="confirmation" title={c.sections.confirmation}>
        <Confirmation className="max-w-xl">
          <ConfirmationTitle>{c.confirmTitle}</ConfirmationTitle>
          <ConfirmationDescription>{c.confirmReason}</ConfirmationDescription>
          <ConfirmationRequest>
            <CodeBlock size="sm">
              <CodeBlockContent wrap>{c.command}</CodeBlockContent>
            </CodeBlock>
          </ConfirmationRequest>
          <ConfirmationActions>
            <ConfirmationAction decision="deny">{c.deny}</ConfirmationAction>
            <ConfirmationAction decision="allow">{c.allow}</ConfirmationAction>
          </ConfirmationActions>
        </Confirmation>
      </Section>
      <Section id="plan" title={c.sections.plan}>
        <Plan className="max-w-xl">
          <PlanHeader>
            <PlanTitle>{c.planTitle}</PlanTitle>
            <PlanProgress done={c.steps.filter((s) => s.status === "done").length} total={c.steps.length} />
            <PlanAction>
              <Button size="xs" variant="outline">
                {c.runPlan}
              </Button>
            </PlanAction>
          </PlanHeader>
          <PlanContent>
            <PlanSteps>
              {c.steps.map((step) => (
                <PlanStep key={step.title} status={step.status}>
                  <PlanStepTitle>{step.title}</PlanStepTitle>
                </PlanStep>
              ))}
            </PlanSteps>
          </PlanContent>
        </Plan>
      </Section>
      <Section id="suggestions" title={c.sections.suggestions}>
        <Row>
          <Suggestions className="max-w-xl">
            {c.suggestions.map((s) => (
              <Suggestion key={s} suggestion={s} />
            ))}
          </Suggestions>
        </Row>
      </Section>
      <Section id="subagents" title={c.sections.subagents}>
        <div className="flex max-w-xl flex-col gap-2">
          {c.subagents.map((agent) => (
            <SubagentChip key={agent.name} status={agent.status}>
              <SubagentChipAvatar>
                <SearchIcon />
              </SubagentChipAvatar>
              <SubagentChipName>{agent.name}</SubagentChipName>
              <SubagentChipTag>{agent.tag}</SubagentChipTag>
              {agent.description ? <SubagentChipDescription>{agent.description}</SubagentChipDescription> : null}
            </SubagentChip>
          ))}
        </div>
      </Section>
      <Section id="changes" title={c.sections.changes}>
        <Changes className="max-w-xl">
          <ChangesHeader>
            <FileDiffIcon />
            <ChangesTitle>{c.changesTitle}</ChangesTitle>
          </ChangesHeader>
          <ChangesList foldAt={3}>
            {c.changes.map((file, i) => (
              <ChangesItem key={file.path + i} render={<button type="button" />}>
                <ChangesItemIcon>{file.del ? <FilePenIcon /> : <FilePlusIcon />}</ChangesItemIcon>
                <ChangesPath path={file.path} />
                <ChangesStat additions={file.add} deletions={file.del} />
                <ChangesItemHint>{c.preview}</ChangesItemHint>
              </ChangesItem>
            ))}
          </ChangesList>
        </Changes>
      </Section>
      <Section id="header" title={c.sections.header}>
        <div className="max-w-xl overflow-hidden rounded-xl border">
          <ChatHeader>
            <ChatHeaderContent>
              <ChatHeaderTitle>{c.headerTitle}</ChatHeaderTitle>
              <ChatHeaderDescription>{c.headerDescription}</ChatHeaderDescription>
            </ChatHeaderContent>
            <Button variant="ghost" size="icon-sm" aria-label="Share">
              <ShareIcon />
            </Button>
          </ChatHeader>
        </div>
      </Section>
    </StressPage>
  )
}

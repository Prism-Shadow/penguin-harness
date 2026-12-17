import * as React from "react"
import {
  BrainIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleSlashIcon,
  CopyIcon,
  FileDiffIcon,
  FilePenIcon,
  FileTextIcon,
  GlobeIcon,
  OctagonXIcon,
  PencilIcon,
  RefreshCcwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react"
import {
  AgentAvatar,
  Alert,
  AlertDescription,
  AlertTitle,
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
  Citation,
  CitationTrigger,
  cn,
  CodeBlock,
  CodeBlockContent,
  Compaction,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  CompactionTrigger,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  Context,
  ContextTrigger,
  Message,
  MessageContent,
  MessageFooter,
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  rollupSubagentStatus,
  Segmented,
  SegmentedItem,
  Separator,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  Suggestion,
  Suggestions,
  Textarea,
  Tool,
  ToolHeader,
  ToolOutput,
  ToolTitle,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
  TreeGroup,
} from "@prismshadow/penguin-kit"

import { AgentSays, Composer, UserSays } from "./pattern-art-agent/common"
import { Pin } from "./pattern-art"
import { FailedRunRow, ReadGroupRow, ReadRow, ToolRow } from "./pattern-art-agent/rows"
import { testRun, tokenRefresh } from "../blocks/demo-data"
import { usePrefs } from "./prefs"
import { ThumbCard } from "./pattern-thumb"

/**
 * The pictures of the agent pattern pages: context window, sub-agents, tool results, reasoning,
 * citations, verification, asking the user and feedback. Built from kit components, fully drawn at
 * load, in both languages (see pattern-art.tsx).
 */

const useT = () => {
  const { lang } = usePrefs()
  return React.useCallback((en: string, zh: string) => (lang === "zh" ? zh : en), [lang]) as (en: string, zh: string) => string
}

const mono = "font-mono"
// A dialog's picture: the popover surface, ring, transparent border and shadow-64; the scrim darkens
// to 40% in light, past the overlay token, at this size (DESIGN.md §Elevation, scaled-down pictures).
const dialogSurface =
  "bg-popover text-popover-foreground ring-foreground/10 shadow-64 border border-transparent ring-1"
const scrim = "bg-black/40 dark:bg-black/65 absolute inset-0"
// A popup drawn still: the flyout fill in dark, as the live one, its ring and shadow (pattern-art.tsx `floating`).
const floatingCard = "bg-popover dark:bg-(--flyout) text-popover-foreground ring-foreground/10 shadow-md ring-1"

/** A short placeholder line, as in pattern-art.tsx. */
function Line({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("bg-muted-foreground/15 dark:bg-muted-foreground/30 block h-1.5 rounded-full", className)} />
}

/** A stage with a state switcher: every state in one grid cell, centred in the height of the
 *  tallest, so a switch moves nothing on the page (DESIGN.md §Density and spacing). */
function Switcher<T extends string>({
  label,
  states,
  render,
  className,
}: {
  label: string
  states: { id: T; label: string }[]
  render: (id: T) => React.ReactNode
  className?: string
}) {
  const [state, setState] = React.useState<T>(states[0].id)
  return (
    <div className="flex w-full flex-col items-center gap-6 self-start">
      <Segmented size="sm" value={state} onValueChange={(v) => setState(v as T)} aria-label={label} className="max-w-full overflow-x-auto">
        {states.map((s) => (
          <SegmentedItem key={s.id} value={s.id} className="shrink-0 whitespace-nowrap">
            {s.label}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className={cn("grid w-full max-w-md grid-cols-[minmax(0,1fr)]", className)}>
        {states.map((s) => (
          <div
            key={s.id}
            className={cn("col-start-1 row-start-1 flex min-w-0 flex-col justify-center gap-3", s.id !== state && "invisible")}
            inert={s.id !== state}
            aria-hidden={s.id !== state || undefined}
          >
            {render(s.id)}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The hint beside the meter. It gives way before the model's name does: in a frame under 24rem
 *  (the phone's, and the two-column frames at 768–1440, which are narrower still) it is dropped. */
function CompactsAt() {
  const t = useT()
  return <span className="text-muted-foreground text-xs whitespace-nowrap @max-sm/art:hidden">{t("Compacts at 95%", "达到 95% 时压缩")}</span>
}

/** The model's name in the composer's tools: whole in every frame (the tools box never gets
 *  narrower than it), as the app's model pill is. */
function ModelName() {
  return <span className="text-muted-foreground shrink-0 px-1 text-xs whitespace-nowrap">Claude Opus 5.5</span>
}

/**
 * The compaction line's figures follow the frame, not the window: the kit's trigger drops the
 * `tokens` unit below the `sm` viewport only, and a two-column frame at 768–1440 is narrower than
 * the phone's. In a frame under 24rem the art shows the short figures, so the title stays whole.
 * (Kit follow-up: CompactionTrigger should decide this by its own width.)
 */
const figuresByFrame =
  "@max-sm/art:[&_[data-slot=compaction-figures]>span:first-child]:hidden @max-sm/art:[&_[data-slot=compaction-figures]>span:last-child]:inline"

/** The kit composer (the shared picture of PromptInput), with the model in its tools and the
 *  context meter before the send button. */
function ComposerStrip({
  used,
  share = false,
  children,
}: {
  used: number
  /** Print the share beside the ring at every tone. The kit's composer shows a calm (default-tone)
   *  ring alone below 45rem; the picture is a desktop composer drawn small, where it shows "12%". */
  share?: boolean
  children?: React.ReactNode
}) {
  return (
    <Composer
      tools={<ModelName />}
      toolsClassName="min-w-fit"
      end={
        <span className="flex items-center gap-2">
          {children}
          <Context usedTokens={used} maxTokens={200_000}>
            {share ? (
              <ContextTrigger tabIndex={-1} className="w-auto! px-3!">
                <span className="tabular-nums">{`${Math.round((used / 200_000) * 100)}%`}</span>
              </ContextTrigger>
            ) : (
              <ContextTrigger tabIndex={-1} />
            )}
          </Context>
        </span>
      }
    />
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Context window                                                                                */
/* -------------------------------------------------------------------------------------------- */

function CompactionGroups({ pinRules = true, pins = false }: { pinRules?: boolean; pins?: boolean }) {
  const t = useT()
  return (
    <CompactionContent>
      <CompactionGroup kind="pinned" className="relative">
        {pins ? <Pin n={2} className="top-0 -left-[4.25rem]" /> : null}
        {pinRules ? (
          <CompactionItem value={1_200}>
            <code className={mono}>AGENTS.md</code>
          </CompactionItem>
        ) : null}
        <CompactionItem value={2_800}>
          <code className={mono}>src/auth/session.ts</code>
        </CompactionItem>
      </CompactionGroup>
      <CompactionGroup kind="summarized">
        {pinRules ? null : (
          <CompactionItem value={1_200}>
            <code className={mono}>AGENTS.md</code>
          </CompactionItem>
        )}
        <CompactionItem value={72_400}>{t("The first 40 turns", "前 40 轮对话")}</CompactionItem>
      </CompactionGroup>
      <CompactionGroup kind="dropped" className="relative">
        {pins ? <Pin n={3} className="top-0 -left-[4.25rem]" /> : null}
        <CompactionItem value={96_000}>
          <code className={mono}>{testRun.command}</code>
          {t(" output, 3 runs", " 的输出，共 3 次")}
        </CompactionItem>
        <CompactionItem value={18_000}>
          <code className={mono}>pnpm-lock.yaml</code>
        </CompactionItem>
      </CompactionGroup>
    </CompactionContent>
  )
}

type ContextState = "filling" | "compacting" | "compacted"

function ContextHero() {
  const t = useT()
  return (
    <Switcher<ContextState>
      label={t("State", "状态")}
      states={[
        { id: "filling", label: t("Filling", "将满") },
        { id: "compacting", label: t("Compacting", "压缩中") },
        { id: "compacted", label: t("Compacted", "已压缩") },
      ]}
      render={(id) => (
        <>
          {id === "filling" ? (
            <Trace>
              <FailedRunRow open={false} />
              <p className="text-sm">{t("One test still fails. I’ll read the token refresh code next.", "还有一个测试失败，接下来我看令牌刷新的代码。")}</p>
            </Trace>
          ) : id === "compacting" ? (
            <Trace>
              <Compaction status="running" before={190_400}>
                <CompactionTrigger className={figuresByFrame} />
              </Compaction>
            </Trace>
          ) : (
            <Trace>
              <Compaction before={190_400} after={23_900} defaultOpen>
                <CompactionTrigger className={figuresByFrame} />
                <CompactionGroups />
              </Compaction>
            </Trace>
          )}
          <ComposerStrip used={id === "filling" ? 171_000 : id === "compacting" ? 190_400 : 23_900} share={id === "compacted"}>
            {id === "filling" ? (
              <CompactsAt />
            ) : null}
          </ComposerStrip>
        </>
      )}
    />
  )
}

const contextArt: Record<string, () => React.ReactNode> = {
  "context-meter-warns": function ContextMeterWarns() {
    const t = useT()
    return (
      <ComposerStrip used={171_000}>
        <CompactsAt />
      </ComposerStrip>
    )
  },
  "context-limit-error": function ContextLimitError() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3">
        <Alert variant="destructive">
          <OctagonXIcon />
          <AlertTitle>{t("Context limit reached", "已达到上下文上限")}</AlertTitle>
          <AlertDescription>{t("Start a new chat to continue.", "请新建对话后继续。")}</AlertDescription>
        </Alert>
        <Composer tools={<ModelName />} toolsClassName="min-w-fit" />
      </div>
    )
  },
  "context-compaction-listed": function ContextCompactionListed() {
    return (
      <Trace className="w-full">
        <Compaction before={190_400} after={23_900} defaultOpen>
          <CompactionTrigger className={figuresByFrame} />
          <CompactionGroups />
        </Compaction>
      </Trace>
    )
  },
  "context-compaction-silent": function ContextCompactionSilent() {
    const t = useT()
    return (
      <div className="text-muted-foreground flex w-full items-center gap-3 text-sm">
        <Separator className="flex-1" />
        <span className="shrink-0">{t("Context compacted", "上下文已压缩")}</span>
        <Separator className="flex-1" />
      </div>
    )
  },
  "context-pinned": function ContextPinned() {
    const t = useT()
    return (
      <Trace className="w-full">
        <Compaction before={190_400} after={23_900} defaultOpen>
          <CompactionTrigger className={figuresByFrame} />
          <CompactionContent>
            <CompactionGroup kind="pinned">
              <CompactionItem value={1_200}>
                <code className={mono}>AGENTS.md</code>
              </CompactionItem>
            </CompactionGroup>
          </CompactionContent>
        </Compaction>
        <ToolRow verb={["Ran", "运行了"]} target={testRun.command} ms={3200} />
      </Trace>
    )
  },
  "context-rules-summarized": function ContextRulesSummarized() {
    const t = useT()
    return (
      <Trace className="w-full">
        <Compaction before={190_400} after={23_900} defaultOpen>
          <CompactionTrigger className={figuresByFrame} />
          <CompactionContent>
            <CompactionGroup kind="summarized">
              <CompactionItem value={1_200}>
                <code className={mono}>AGENTS.md</code>
              </CompactionItem>
            </CompactionGroup>
          </CompactionContent>
        </Compaction>
        {/* The cost shows in the next step: the summary lost the project's package manager. */}
        <FailedRunRow summary={false} command="yarn test" failure={"$ yarn test\nzsh: command not found: yarn"} />
      </Trace>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Sub-agents                                                                                    */
/* -------------------------------------------------------------------------------------------- */

const dropCommand = "psql -c \"DROP TABLE sessions_old\""

function AgentTree({
  fixerStatus = rollupSubagentStatus(["running", "waiting"]),
  costs = true,
  researcherStatus = "done",
  statuses = true,
  pins = false,
}: {
  fixerStatus?: React.ComponentProps<typeof SubagentTreeItem>["status"]
  /** The Researcher's own mark: "stopped" where the person stopped the wrong agent. */
  researcherStatus?: React.ComponentProps<typeof SubagentTreeItem>["status"]
  costs?: boolean
  /** Each row's status as a mark and a word (the Status pattern). Off where the picture is about
   *  something else, rather than a mark without its word. */
  statuses?: boolean
  pins?: boolean
}) {
  const t = useT()
  const st = (s: React.ComponentProps<typeof SubagentTreeItem>["status"]) => (statuses ? s : "done")
  const lead = rollupSubagentStatus(["done", fixerStatus ?? "done"])
  const cost = (v: string) => (costs ? <SubagentTreeMeta>{v}</SubagentTreeMeta> : null)
  return (
    <SubagentTree
      defaultExpanded={["lead"]}
      defaultValue="lead"
      // The kit sizes the status column to its widest word and drops the tag before it cuts a
      // name. In a frame under 24rem the avatar goes too, so the row keeps what the picture is
      // about: the name, the cost, the status and its word.
      className="w-full @max-sm/art:[&_[data-slot=subagent-chip-avatar]]:hidden"
      tabIndex={-1}
    >
      <SubagentTreeItem value="lead" status={st(lead)}>
        <SubagentTreeRow className="relative" statusLabel={lead === "waiting" ? t("1 waiting", "1 个待审批") : undefined}>
          {pins ? <Pin n={1} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
          <SubagentChipAvatar>
            <AgentAvatar id="agent_lead" size="sm" />
          </SubagentChipAvatar>
          <SubagentChipName>{t("Lead", "主 Agent")}</SubagentChipName>
          {cost("$0.20")}
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="researcher" status={researcherStatus}>
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_researcher" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>{t("Researcher", "研究员")}</SubagentChipName>
              <SubagentChipTag>a3f9</SubagentChipTag>
              {cost("$0.31")}
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="fixer" status={st(fixerStatus)}>
            <SubagentTreeRow className="relative">
              {pins ? <Pin n={2} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
              <SubagentChipAvatar>
                <AgentAvatar id="agent_fixer" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>{t("Fixer", "修复者")}</SubagentChipName>
              <SubagentChipTag>7c21</SubagentChipTag>
              {cost("$0.98")}
            </SubagentTreeRow>
            <TreeGroup>
              <SubagentTreeItem value="migrator" status={st("waiting")}>
                <SubagentTreeRow>
                  <SubagentChipName>{t("Migrator", "迁移者")}</SubagentChipName>
                </SubagentTreeRow>
              </SubagentTreeItem>
            </TreeGroup>
          </SubagentTreeItem>
          <SubagentTreeItem value="tests" status={st("running")}>
            <SubagentTreeRow className="relative">
              {pins ? <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
              <SubagentChipAvatar>
                <AgentAvatar id="agent_tests" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>{t("Test runner", "测试运行者")}</SubagentChipName>
              <SubagentChipTag>e04b</SubagentChipTag>
              {cost("$0.15")}
            </SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
    </SubagentTree>
  )
}

/**
 * The card of the cost pictures: the tree and its total. The kit measures the tree's status column
 * into `--subagent-status-width` on the tree; the card copies it, so the total under the tree can
 * end where the costs it sums end (the status column and the row's 8px gap to its end).
 */
function CostCard({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const card = ref.current
    const tree = card?.querySelector<HTMLElement>("[data-slot=subagent-tree]")
    if (!card || !tree) return
    const copy = () => card.style.setProperty("--subagent-status-width", tree.style.getPropertyValue("--subagent-status-width"))
    copy()
    const observer = new MutationObserver(copy)
    observer.observe(tree, { attributes: true, attributeFilter: ["style"] })
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      className="bg-card ring-foreground/10 flex w-full flex-col rounded-xl p-2 ring-1 [&_[data-slot=subagent-chip-tag]]:hidden"
    >
      {children}
    </div>
  )
}

/** The sum, in the cost column: its end inset is the status column plus the row's gap to it. */
function CostTotal() {
  const t = useT()
  return (
    <span className="text-muted-foreground mt-1 flex justify-between border-t ps-2 pe-[calc(var(--subagent-status-width,--spacing(18))+--spacing(3.5))] pt-2 text-xs">
      <span>{t("Total", "合计")}</span>
      <span className="tabular-nums">$1.64</span>
    </span>
  )
}

/** Who is asking, as a short tree: the Migrator waits under the Fixer while the Test runner runs.
 *  `stoppedTests` is the cost of an approval that names nobody: the person stopped the wrong one. */
function AskingTree({ stoppedTests = false }: { stoppedTests?: boolean }) {
  const t = useT()
  return (
    <SubagentTree
      defaultExpanded={["fixer"]}
      defaultValue={stoppedTests ? "tests" : "migrator"}
      className="bg-card ring-foreground/10 w-full rounded-xl p-2 ring-1"
      tabIndex={-1}
    >
      <SubagentTreeItem value="fixer" status="waiting">
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <AgentAvatar id="agent_fixer" size="sm" />
          </SubagentChipAvatar>
          <SubagentChipName>{t("Fixer", "修复者")}</SubagentChipName>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="migrator" status="waiting">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_migrator" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>{t("Migrator", "迁移者")}</SubagentChipName>
            </SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
      <SubagentTreeItem value="tests" status={stoppedTests ? "stopped" : "running"}>
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <AgentAvatar id="agent_tests" size="sm" />
          </SubagentChipAvatar>
          <SubagentChipName>{t("Test runner", "测试运行者")}</SubagentChipName>
        </SubagentTreeRow>
      </SubagentTreeItem>
    </SubagentTree>
  )
}

/** The approval a sub-agent sends up, named after the agent that asks. */
function SubagentApproval({ named = true, pin = false }: { named?: boolean; pin?: boolean }) {
  const t = useT()
  return (
    <Confirmation state="approval-requested" className="relative">
      {pin ? <Pin n={4} className="top-3.5 -left-8" /> : null}
      <ConfirmationTitle>
        {named ? (
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            {t("Allow", "允许")}
            <span className="inline-flex items-center gap-1">
              <SubagentChipAvatar>
                <AgentAvatar id="agent_migrator" size="sm" />
              </SubagentChipAvatar>
              <span className="font-medium">{t("Migrator", "迁移者")}</span>
            </span>
            {t("to run this command?", "运行这条命令吗？")}
          </span>
        ) : (
          t("Allow the agent to run this command?", "允许 Agent 运行这条命令吗？")
        )}
      </ConfirmationTitle>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>{dropCommand}</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">{t("Deny", "拒绝")}</ConfirmationAction>
        <ConfirmationAction decision="allow">{t("Allow once", "仅本次允许")}</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}

function SubagentsHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <div className="bg-card ring-foreground/10 rounded-xl p-2 ring-1">
        <AgentTree pins />
      </div>
      <SubagentApproval pin />
    </div>
  )
}

const subagentArt: Record<string, () => React.ReactNode> = {
  "subagent-rollup": () => (
    <div className="bg-card ring-foreground/10 w-full rounded-xl p-2 ring-1">
      <AgentTree costs={false} fixerStatus="waiting" />
    </div>
  ),
  "subagent-rollup-hidden": () => (
    <div className="bg-card ring-foreground/10 w-full rounded-xl p-2 ring-1">
      <AgentTree costs={false} fixerStatus="running" />
    </div>
  ),
  "subagent-approval-named": () => (
    <div className="flex w-full flex-col gap-3">
      <AskingTree />
      <SubagentApproval />
    </div>
  ),
  "subagent-approval-anonymous": () => (
    <div className="flex w-full flex-col gap-3">
      <AskingTree stoppedTests />
      <SubagentApproval named={false} />
    </div>
  ),
  "subagent-cost-per-row": function SubagentCostPerRow() {
    return (
      <CostCard>
        <AgentTree fixerStatus="running" />
        <CostTotal />
      </CostCard>
    )
  },
  "subagent-cost-total": function SubagentCostTotal() {
    // The decision a bare total leads to: the person guessed, stopped the Researcher, and the
    // Fixer, the agent actually spending, kept running.
    return (
      <CostCard>
        <AgentTree costs={false} researcherStatus="stopped" fixerStatus="running" />
        <CostTotal />
      </CostCard>
    )
  },

}

/* -------------------------------------------------------------------------------------------- */
/* Tool results                                                                                  */
/* -------------------------------------------------------------------------------------------- */


function EditedFiles() {
  const t = useT()
  return (
    <Changes className="w-full">
      <ChangesHeader>
        <FileDiffIcon />
        <ChangesTitle>{t(`${tokenRefresh.files.length} files changed`, `改动了 ${tokenRefresh.files.length} 个文件`)}</ChangesTitle>
        <ChangesAction>
          <Button variant="ghost" size="xs" tabIndex={-1}>
            {t("Review", "审查")}
          </Button>
        </ChangesAction>
      </ChangesHeader>
      <ChangesList>
        {tokenRefresh.files.map(({ path, added: a, removed: d }) => ({ path, a, d })).map((f) => (
          <ChangesItem key={f.path}>
            <ChangesItemIcon>
              <FilePenIcon />
            </ChangesItemIcon>
            <ChangesPath path={f.path} />
            <ChangesStat additions={f.a} deletions={f.d} />
          </ChangesItem>
        ))}
      </ChangesList>
    </Changes>
  )
}

function ToolResultsHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <Trace>
        <div className="relative">
          <Pin n={1} className="top-0 -left-8" />
          <ReadGroupRow />
        </div>
        <div className="relative">
          <Pin n={2} className="top-0 -left-8" />
          <FailedRunRow />
        </div>
      </Trace>
      <div className="relative">
        <Pin n={3} className="top-2.5 -left-8" />
        <EditedFiles />
      </div>
    </div>
  )
}

const toolArt: Record<string, () => React.ReactNode> = {
  "tool-reads-folded": function ToolReadsFolded() {
    const t = useT()
    return (
      <Trace className="w-full">
        <ReadGroupRow />
        <p className="text-sm">{t(tokenRefresh.cause.en, tokenRefresh.cause.zh)}</p>
      </Trace>
    )
  },
  "tool-reads-expanded": function ToolReadsExpanded() {
    const t = useT()
    // demo-data's six reads, each with its first line; token.ts holds the TOKEN_TTL Citations cites.
    const firstLine: Record<string, string> = {
      "src/auth/refresh.ts": "export function scheduleRefresh(t: Token) {",
      "src/auth/session.ts": "export function getSession(req) {",
      "src/auth/token.ts": `export const TOKEN_TTL = ${tokenRefresh.ttlMinutes} * 60`,
      "src/auth/refresh.test.ts": 'describe("scheduleRefresh", () => {',
      "src/api/client.ts": "export async function request(path: string) {",
      "src/api/retry.ts": "export function retryOn401(fn) {",
    }
    const files = tokenRefresh.reads.map((f) => [f, firstLine[f]] as const)
    // All six reads, open; the frame cuts them off before the answer, which is the point.
    return (
      <Trace className="max-h-80 w-full overflow-hidden [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
        {files.map(([f, line]) => (
          <ReadRow key={f} path={f} open>
            <ToolOutput output={line} />
          </ReadRow>
        ))}
      </Trace>
    )
  },
  "tool-failure-open": () => (
    <Trace className="w-full">
      <FailedRunRow />
    </Trace>
  ),
  // The failure folded away: the person has to ask what broke.
  "tool-failure-closed": function ToolFailureClosed() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-4">
        <Trace className="w-full">
          <FailedRunRow open={false} />
        </Trace>
        <UserSays>{t("Which test failed, and why?", "哪个测试失败了？为什么？")}</UserSays>
      </div>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Reasoning                                                                                     */
/* -------------------------------------------------------------------------------------------- */

/** The story's cause and fix (demo-data tokenRefresh): the refresh waits for expiresAt; start it 30 s early. */
function useThinking() {
  const t = useT()
  return t(
    "The test expects a refresh 30 s before expiry and sees none. scheduleRefresh waits for expiresAt, so the first request after it fails with 401.",
    "测试要求在过期前 30 秒刷新，结果一次也没有。scheduleRefresh 要等到 expiresAt 才刷新，所以过期后的第一个请求返回 401。"
  )
}

function useAnswer() {
  const t = useT()
  return t(
    "The refresh starts only when the token expires. Start it 30 seconds early.",
    "刷新要等令牌过期才开始。改成提前 30 秒。"
  )
}

/** Feedback's retried answer, the one the person rates “Not correct”: it blames a middleware, which is wrong. */
function useWrongAnswer() {
  const t = useT()
  return t(
    "The middleware rejects an expired token before it tries to refresh it. Move the refresh above the expiry check.",
    "中间件在尝试刷新之前就拒绝了过期的令牌。把刷新移到过期检查之前即可。"
  )
}

type ReasoningState = "thinking" | "answered" | "opened" | "hidden"

function ReasoningHero() {
  const t = useT()
  const thinking = useThinking()
  const answer = useAnswer()
  return (
    <Switcher<ReasoningState>
      label={t("State", "状态")}
      states={[
        { id: "thinking", label: t("Thinking", "思考中") },
        { id: "answered", label: t("Answering", "回答中") },
        { id: "opened", label: t("Opened", "已展开") },
        { id: "hidden", label: t("Hidden", "不公开") },
      ]}
      render={(id) =>
        id === "thinking" ? (
          <Reasoning isStreaming open>
            <ReasoningTrigger tabIndex={-1} />
            <ReasoningContent>{thinking.slice(0, Math.round(thinking.length * 0.55))}</ReasoningContent>
          </Reasoning>
        ) : id === "hidden" ? (
          <>
            <Reasoning duration={12} open>
              <ReasoningTrigger tabIndex={-1} />
              <ReasoningContent>
                {t("This model doesn’t share its thinking.", "这个模型不公开思考内容。")}
              </ReasoningContent>
            </Reasoning>
            <p className="text-sm text-pretty">{answer}</p>
          </>
        ) : (
          <>
            <Reasoning duration={12} open={id === "opened"}>
              <ReasoningTrigger tabIndex={-1} />
              <ReasoningContent>{thinking}</ReasoningContent>
            </Reasoning>
            <p className="text-sm text-pretty">{answer}</p>
          </>
        )
      }
    />
  )
}

const reasoningArt: Record<string, () => React.ReactNode> = {
  "reasoning-folded": function ReasoningFolded() {
    const thinking = useThinking()
    const answer = useAnswer()
    return (
      <div className="flex w-full flex-col gap-3">
        <Reasoning duration={12} open={false}>
          <ReasoningTrigger tabIndex={-1} />
          <ReasoningContent>{thinking}</ReasoningContent>
        </Reasoning>
        <p className="text-sm text-pretty">{answer}</p>
      </div>
    )
  },
  "reasoning-wall": function ReasoningWall() {
    const t = useT()
    const thinking = useThinking()
    const more = t(
      "The retry in src/api/client.ts then signs the person out instead of waiting for the new token.",
      "之后 src/api/client.ts 里的重试会直接让用户登出，而不是等新令牌。"
    )
    const answer = useAnswer()
    return (
      <div className="flex w-full flex-col gap-3">
        <Reasoning duration={12} open>
          <ReasoningTrigger tabIndex={-1} />
          <ReasoningContent>{`${thinking}\n\n${more}`}</ReasoningContent>
        </Reasoning>
        <p className="text-sm text-pretty">{answer}</p>
      </div>
    )
  },
  "reasoning-hidden-said": function ReasoningHiddenSaid() {
    const t = useT()
    return (
      <Reasoning duration={12} open className="w-full">
        <ReasoningTrigger tabIndex={-1} />
        <ReasoningContent>
          {t("This model doesn’t share its thinking.", "这个模型不公开思考内容。")}
        </ReasoningContent>
      </Reasoning>
    )
  },
  "reasoning-hidden-empty": () => (
    <Reasoning duration={12} open className="w-full">
      <ReasoningTrigger tabIndex={-1} />
      <ReasoningContent>{" "}</ReasoningContent>
    </Reasoning>
  ),
}

/* -------------------------------------------------------------------------------------------- */
/* Citations                                                                                     */
/* -------------------------------------------------------------------------------------------- */

function Marker({ n }: { n: number }) {
  return (
    <Citation index={n}>
      {/* On the picture's muted stage the chip takes the page's surface, so the marker still reads. */}
      <CitationTrigger tabIndex={-1} className="bg-background text-foreground ring-foreground/10 ring-1" />
    </Citation>
  )
}

function CitedAnswer({ markers = true, pin = false }: { markers?: boolean; pin?: boolean }) {
  const t = useT()
  return (
    <p className="relative text-sm leading-6 text-pretty">
      {/* The anatomy pins of this page are letters, in the gutter: the picture's own digits are
          the citation markers. */}
      {pin ? <Pin n="A" className="top-0.5 -left-8" /> : null}
      {/* The marker stays on the line with the word before it and the punctuation after it. */}
      {t("A session expires after 15 ", "会话在 15 分钟后")}
      <span className="whitespace-nowrap">
        {t("minutes", "过期")}
        {markers ? <Marker n={1} /> : null}
        {t(",", "，")}
      </span>
      {t(" but the docs still say an ", "但文档里写的仍是一")}
      <span className="whitespace-nowrap">
        {t("hour", "小时")}
        {markers ? <Marker n={2} /> : null}
        {t(".", "。")}
      </span>
    </p>
  )
}

function SourceList({ pins = false }: { pins?: boolean }) {
  const t = useT()
  return (
    // Open and still, the kit's row clips nothing, so the rows' pins can sit in the hero's gutter.
    <TraceCollapsible defaultOpen>
      <TraceCollapsibleTrigger tabIndex={-1}>
        <TraceLine>
          <TraceIcon>
            <GlobeIcon />
          </TraceIcon>
          <TraceTitle>{t("2 sources", "2 个来源")}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <ol className="flex flex-col gap-2 text-sm">
          <li className="relative flex min-w-0 items-center gap-2">
            <Marker n={1} />
            <FileTextIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
            <code className={cn(mono, "min-w-0 text-[13px] break-all")}>src/auth/token.ts:12</code>
            {pins ? <Pin n="C" className="top-1/2 -left-14 -translate-y-1/2" /> : null}
          </li>
          <li className="relative flex min-w-0 items-center gap-2">
            <Marker n={2} />
            <GlobeIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
            <span className="min-w-0">
              {t("Session lifetime", "会话有效期")}
              <span className="text-muted-foreground"> · penguin.ooo</span>
            </span>
            {pins ? <Pin n="D" className="top-1/2 -left-14 -translate-y-1/2" /> : null}
          </li>
        </ol>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function CitationsHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <CitedAnswer pin />
      <div className="relative">
        <Pin n="B" className="top-0 -left-8" />
        <SourceList pins />
      </div>
    </div>
  )
}

/**
 * The source card a citation opens, drawn still under its marker or link (a picture: the kit's
 * Citation card is a popup, so its open state is drawn with the popup surface): the file and line,
 * and the line itself.
 */
function CitedLineCard({ className }: { className?: string }) {
  return (
    <div className={cn(floatingCard, "flex w-full max-w-72 flex-col gap-2 rounded-lg p-2.5", className)}>
      <span className="flex min-w-0 items-center gap-1.5 text-xs">
        <FileTextIcon aria-hidden="true" className="text-muted-foreground size-3.5 shrink-0" />
        <code className={cn(mono, "min-w-0 break-all")}>src/auth/token.ts:12</code>
      </span>
      <CodeBlock size="sm" className="rounded-md">
        <CodeBlockContent>{"export const TOKEN_TTL = 15 * 60"}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}

const citationArt: Record<string, () => React.ReactNode> = {
  "citation-file-line": function CitationFileLine() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-2">
        <p className="text-sm leading-6 text-pretty">
          {t("The token lives for 15 minutes, set in ", "令牌的有效期是 15 分钟，在 ")}
          <code className={cn(mono, "decoration-foreground/40 underline underline-offset-2")}>src/auth/token.ts:12</code>
          {t(".", " 里设置。")}
        </p>
        <CitedLineCard />
      </div>
    )
  },
  "citation-vague": function CitationVague() {
    const t = useT()
    return (
      <p className="w-full text-sm leading-6 text-pretty">
        {t("The token lives for 15 minutes, set in the auth module.", "令牌的有效期是 15 分钟，在认证模块里设置。")}
      </p>
    )
  },
  "citation-inline": () => (
    <div className="flex w-full flex-col gap-2">
      <CitedAnswer />
      <CitedLineCard />
    </div>
  ),
  "citation-list-only": () => (
    <div className="flex w-full flex-col gap-3">
      <CitedAnswer markers={false} />
      <SourceList />
    </div>
  ),
}

/* -------------------------------------------------------------------------------------------- */
/* Verification                                                                                  */
/* -------------------------------------------------------------------------------------------- */

function CheckGroup({ title, children, pin }: { title: string; children: React.ReactNode; pin?: number }) {
  return (
    <section className="relative flex flex-col gap-1.5">
      {pin ? <Pin n={pin} className="top-0 -left-8" /> : null}
      <span className="text-xs font-medium">{title}</span>
      <Trace className="gap-1.5">{children}</Trace>
    </section>
  )
}

function Check({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <TraceLine className="items-start text-pretty [&_[data-slot=trace-icon]]:mt-0.5">
      <TraceIcon>{icon}</TraceIcon>
      <TraceTitle className="whitespace-normal break-keep">{children}</TraceTitle>
    </TraceLine>
  )
}

/** The two checks it ran, as the tool calls they were: the name, the command, and the result in
 *  the row's figure column, so both results end on one edge and no row wraps. */
function Verified() {
  const t = useT()
  return (
    <>
      <ToolRow
        verb={["Ran", "运行了"]}
        target={tokenRefresh.testCommand}
        note={t(`${tokenRefresh.tests} passed`, `${tokenRefresh.tests} 个通过`)}
      />
      <ToolRow verb={["Ran", "运行了"]} target="tsc --noEmit" note={t("no errors", "没有错误")} />
    </>
  )
}

function VerificationSummary({ pins = false }: { pins?: boolean }) {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-sm text-pretty">{t(tokenRefresh.fix.en, tokenRefresh.fix.zh)}</p>
      <CheckGroup title={t("Verified", "已验证")} pin={pins ? 1 : undefined}>
        <Verified />
      </CheckGroup>
      <CheckGroup title={t("Assumed", "假设")} pin={pins ? 2 : undefined}>
        <Check icon={<CircleDashedIcon />}>
          {t("Sessions are stored in Redis in production, per ", "生产环境用 Redis 存会话，依据 ")}
          <code className={mono}>.env.example</code>
        </Check>
      </CheckGroup>
      <CheckGroup title={t("Skipped", "已跳过")} pin={pins ? 3 : undefined}>
        <Check icon={<CircleSlashIcon />}>{t("The end-to-end tests: no browser on this machine", "端到端测试：本机上没有浏览器")}</Check>
      </CheckGroup>
    </div>
  )
}

function VerificationHero() {
  const t = useT()
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <VerificationSummary pins />
      <div className="relative flex">
        <Pin n={4} className="top-1/2 -left-8 -translate-y-1/2" />
        <Button variant="outline" size="sm" tabIndex={-1} className="rounded-full px-3 text-sm">
          {t("Run the end-to-end tests", "运行端到端测试")}
        </Button>
      </div>
    </div>
  )
}

const verificationArt: Record<string, () => React.ReactNode> = {
  "verify-evidence": function VerifyEvidence() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3">
        <p className="text-sm">{t(tokenRefresh.fix.en, tokenRefresh.fix.zh)}</p>
        <CheckGroup title={t("Verified", "已验证")}>
          <Verified />
        </CheckGroup>
      </div>
    )
  },
  "verify-claim": function VerifyClaim() {
    const t = useT()
    return (
      <p className="w-full text-sm text-pretty break-keep">
        {t(`${tokenRefresh.fix.en} I’ve verified that everything works.`, `${tokenRefresh.fix.zh}我已经验证过，一切正常。`)}
      </p>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Asking the user                                                                               */
/* -------------------------------------------------------------------------------------------- */

const questionItems = [{ name: "database" }] as const

/** The question as it sits in the conversation: a Questionnaire of one item. `compact` keeps the
 *  title and the two choices, for a picture about where the question sits rather than what it
 *  holds. */
function Question({ pins = false, compact = false, className }: { pins?: boolean; compact?: boolean; className?: string }) {
  const t = useT()
  return (
    <Questionnaire
      items={questionItems}
      defaultItem="database"
      shortcuts="numbers"
      className={cn("bg-card ring-foreground/10 relative rounded-xl p-4 ring-1", className)}
    >
      <QuestionnaireItem name="database" className="relative">
        <QuestionnaireTitle>{t("Which database should the migration run on?", "迁移要在哪个数据库上运行？")}</QuestionnaireTitle>
        {compact ? null : (
          <QuestionnaireDescription className="relative">
            {pins ? <Pin n={1} className="top-1/2 -left-12 -translate-y-1/2" /> : null}
            <code className={mono}>DATABASE_URL</code>
            {t(" isn’t set, so I can’t tell.", " 没有设置，我无法判断。")}
          </QuestionnaireDescription>
        )}
        <QuestionnaireChoices className="relative">
          {pins ? <Pin n={2} className="top-3 -left-12" /> : null}
          <QuestionnaireChoice value="postgres" defaultChecked>
            Postgres
            {compact ? null : (
              <QuestionnaireChoiceDescription className="break-keep">
                {t("As in ", "与 ")}
                <code className={mono}>docker-compose.yml</code>
                {t("", " 一致")}
              </QuestionnaireChoiceDescription>
            )}
          </QuestionnaireChoice>
          <QuestionnaireChoice value="sqlite">
            SQLite
            {compact ? null : (
              <QuestionnaireChoiceDescription>{t("Only for local runs", "仅限本地运行")}</QuestionnaireChoiceDescription>
            )}
          </QuestionnaireChoice>
          {compact ? null : (
            <span className="relative">
              {pins ? <Pin n={3} className="top-1/2 -left-12 -translate-y-1/2" /> : null}
              <QuestionnaireInput aria-label={t("Another database", "其他数据库")} placeholder={t("Something else…", "其他…")} />
            </span>
          )}
        </QuestionnaireChoices>
      </QuestionnaireItem>
      {/* Below sm the actions wrap instead of running past the card. */}
      <QuestionnaireActions className="relative flex flex-wrap items-center justify-end sm:grid">
        {pins ? <Pin n={4} className="top-1/2 -left-12 -translate-y-1/2" /> : null}
        {compact ? null : (
          <QuestionnaireSkip className="whitespace-nowrap">{t("Skip, use Postgres", "跳过，用 Postgres")}</QuestionnaireSkip>
        )}
        <QuestionnaireSubmit>{t("Continue", "继续")}</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  )
}

function AskingHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <Question pins />
    </div>
  )
}

const askingArt: Record<string, () => React.ReactNode> = {
  "ask-choices": function AskAnswered() {
    // The result of the one click: the question folds into its answer, and the agent goes on.
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3 text-sm">
        <div className="bg-card ring-foreground/10 flex flex-col gap-1 rounded-xl px-4 py-3 ring-1">
          <span className="text-muted-foreground text-xs">{t("Which database should the migration run on?", "迁移要在哪个数据库上运行？")}</span>
          <span className="flex items-center gap-1.5">
            <CircleCheckIcon aria-hidden="true" className="text-success size-4 shrink-0" />
            <span className="font-medium">Postgres</span>
          </span>
          <span className="text-muted-foreground ps-5.5 text-xs break-keep">
            {t("As in ", "与 ")}
            <code className={mono}>docker-compose.yml</code>
            {t("", " 一致")}
          </span>
        </div>
        <Trace>
          <Tool state="input-available">
            <ToolHeader>
              <ToolTitle>{t("Running the migration on Postgres", "正在 Postgres 上运行迁移")}</ToolTitle>
            </ToolHeader>
          </Tool>
        </Trace>
      </div>
    )
  },
  "ask-open": function AskOpen() {
    const t = useT()
    return (
      <div className="bg-card ring-foreground/10 flex w-full flex-col gap-3 rounded-xl p-4 text-sm ring-1">
        <span className="flex flex-col gap-1">
          <span className="text-base leading-snug font-medium">{t("Which database should the migration run on?", "迁移要在哪个数据库上运行？")}</span>
          <span className="text-muted-foreground">
            <code className={mono}>DATABASE_URL</code>
            {t(" isn’t set, so I can’t tell.", " 没有设置，我无法判断。")}
          </span>
        </span>
        <Textarea className="min-h-16 resize-none" tabIndex={-1} readOnly />
        <span className="flex justify-end">
          <Button className="rounded-full px-3" tabIndex={-1}>
            {t("Send", "发送")}
          </Button>
        </span>
      </div>
    )
  },
  "ask-inline": () => (
    <div className="bg-card flex w-full flex-col gap-3 rounded-lg border p-3 text-sm">
      <MigrationTurns />
      <Question compact />
    </div>
  ),
  "ask-dialog": () => (
    // The same turns, with the question in a dialog over them: they are there, and out of reach.
    <div className="bg-card relative grid w-full overflow-hidden rounded-lg border text-sm">
      <div className="col-start-1 row-start-1 flex flex-col gap-3 p-3">
        <MigrationTurns />
      </div>
      <span className={scrim} />
      <div className="relative col-start-1 row-start-1 px-4 pt-16 pb-4">
        <Question compact className={dialogSurface} />
      </div>
    </div>
  ),
}

/** The two turns before the question: what the person asked for, and the plan it led to. */
function MigrationTurns() {
  const t = useT()
  return (
    <>
      <UserSays>{t("Drop the old sessions table.", "把旧的 sessions 表删掉。")}</UserSays>
      <AgentSays>
        <p>
          {t("I wrote ", "我写好了 ")}
          <code className={mono}>drop_sessions_old.sql</code>
          {t(". ", "。")}
          <code className={mono}>DATABASE_URL</code>
          {t(" isn’t set, so I can’t tell where it runs.", " 没有设置，我不知道该在哪里运行。")}
        </p>
      </AgentSays>
    </>
  )
}

/* -------------------------------------------------------------------------------------------- */
/* Feedback                                                                                      */
/* -------------------------------------------------------------------------------------------- */

function IconAction({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Button variant="ghost" size="icon-sm" tabIndex={-1} aria-label={label}>
      {children}
    </Button>
  )
}

function Versions({ current, total }: { current: number; total: number }) {
  const t = useT()
  return (
    <span className="text-muted-foreground flex items-center text-xs tabular-nums">
      <IconAction label={t("Previous version", "上一个版本")}>
        <ChevronLeftIcon />
      </IconAction>
      {current} / {total}
      <IconAction label={t("Next version", "下一个版本")}>
        <ChevronRightIcon />
      </IconAction>
    </span>
  )
}

function Answer({
  versions,
  rated,
  pins = false,
  body,
  children,
}: {
  versions?: [number, number]
  rated?: "down"
  pins?: boolean
  /** The response itself, when it is not the usual one (an earlier version). */
  body?: React.ReactNode
  children?: React.ReactNode
}) {
  const t = useT()
  const answer = useWrongAnswer()
  return (
    <Message className="w-full">
      <MessageContent>
        {body ?? <p className="text-sm text-pretty">{answer}</p>}
        <MessageFooter className="relative -ml-2 flex-wrap">
          {pins ? <Pin n={2} className="top-1/2 -left-6 -translate-y-1/2" /> : null}
          <IconAction label={t("Copy", "复制")}>
            <CopyIcon />
          </IconAction>
          <IconAction label={t("Good response", "回复得好")}>
            <ThumbsUpIcon />
          </IconAction>
          <IconAction label={t("Bad response", "回复得不好")}>
            <ThumbsDownIcon className={rated === "down" ? "fill-current" : undefined} />
          </IconAction>
          <IconAction label={t("Retry", "重试")}>
            <RefreshCcwIcon />
          </IconAction>
          {versions ? (
            <span className="flex items-center gap-1">
              <Versions current={versions[0]} total={versions[1]} />
              {pins ? <Pin n={3} className="static" /> : null}
            </span>
          ) : null}
        </MessageFooter>
        {children}
      </MessageContent>
    </Message>
  )
}

/** The person's message; after an edit it carries the branch arrows, as a retried response carries its versions. */
function Prompt({ pin = false, branches }: { pin?: boolean; branches?: [number, number] }) {
  const t = useT()
  return (
    <Message align="end" className="w-full">
      <MessageContent>
        <Bubble variant="muted" align="end">
          <BubbleContent>{t("Why do expired sessions get a 401?", "为什么过期的会话会返回 401？")}</BubbleContent>
        </Bubble>
        <MessageFooter className="relative">
          {pin ? <Pin n={1} className="top-1/2 -left-6 -translate-y-1/2" /> : null}
          <IconAction label={t("Edit", "编辑")}>
            <PencilIcon />
          </IconAction>
          {branches ? <Versions current={branches[0]} total={branches[1]} /> : null}
        </MessageFooter>
      </MessageContent>
    </Message>
  )
}

function FeedbackHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 sm:pl-0">
      <Prompt pin branches={[2, 2]} />
      <Answer versions={[2, 2]} pins />
    </div>
  )
}

function ReasonChips() {
  const t = useT()
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <span className="text-muted-foreground text-xs">{t("What was wrong?", "哪里不好？")}</span>
      <Suggestions className="flex-wrap">
        {[t("Not correct", "不正确"), t("Didn’t follow the request", "没有按要求做"), t("Too long", "太长")].map((c) => (
          <Suggestion key={c} suggestion={c} tabIndex={-1} />
        ))}
      </Suggestions>
    </div>
  )
}

const feedbackArt: Record<string, () => React.ReactNode> = {
  // The first response, reached with the arrows after a retry: a different answer, with code, so
  // the picture shows what Retry kept rather than one more control.
  "feedback-versions": function FeedbackVersions() {
    const t = useT()
    return (
      <Answer
        versions={[1, 2]}
        body={
          <div className="flex flex-col gap-2">
            <p className="text-sm text-pretty">
              {t("Refresh the token in the client, 30 seconds before it expires:", "在客户端提前 30 秒刷新令牌：")}
            </p>
            <CodeBlock size="sm" className="rounded-md">
              <CodeBlockContent wrap>{"if (token.expiresAt - Date.now() < 30_000) await refresh()"}</CodeBlockContent>
            </CodeBlock>
          </div>
        }
      />
    )
  },
  // Retry took the first response away: the person comes back for it and can't get it.
  "feedback-replaced": function FeedbackReplaced() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-4">
        <Answer />
        <UserSays>{t("The first answer had the code. Where did it go?", "第一个回复里有代码，去哪了？")}</UserSays>
      </div>
    )
  },
  "feedback-reason-inline": () => (
    <Answer rated="down">
      <ReasonChips />
    </Answer>
  ),
  "feedback-reason-form": function FeedbackReasonForm() {
    const t = useT()
    // The dialog sits in the flow, over the scrim; the conversation shows dimmed above and below it.
    return (
      <div className="bg-card relative flex w-full flex-col gap-3 overflow-hidden rounded-lg border p-3">
        <Answer rated="down" />
        <span className={scrim} />
        <div className={cn(dialogSurface, "relative mx-3 flex flex-col gap-2 rounded-xl p-3 text-sm")}>
          <span className="font-medium">{t("Tell us what went wrong", "告诉我们哪里出了问题")}</span>
          <Textarea className="min-h-14 resize-none" placeholder={t("Required", "必填")} tabIndex={-1} readOnly />
          <span className="flex justify-end gap-1.5">
            <Button size="sm" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
            <Button size="sm" tabIndex={-1}>
              {t("Submit", "提交")}
            </Button>
          </span>
        </div>
      </div>
    )
  },
}

/* -------------------------------------------------------------------------------------------- */
/* Thumbnails for /patterns                                                                      */
/* -------------------------------------------------------------------------------------------- */

function ContextThumb() {
  // The meter at its real size, beside the composer line: how full the window is, at a glance,
  // and no louder than the other thumbnails' dots.
  return (
    <ThumbCard>
      <Line className="w-3/4" />
      <Line className="w-1/2" />
      <span className="ring-foreground/10 flex items-center gap-2 rounded-md px-2 py-1.5 ring-1">
        <Line className="w-1/2" />
        <span className="flex-1" />
        <svg aria-hidden="true" viewBox="0 0 36 36" className="size-4 shrink-0 -rotate-90">
          <circle cx="18" cy="18" r="14" fill="none" strokeWidth="5" className="stroke-foreground/15" />
          <circle cx="18" cy="18" r="14" fill="none" strokeWidth="5" strokeDasharray="88" strokeDashoffset="18" className="stroke-warning" />
        </svg>
      </span>
    </ThumbCard>
  )
}

function SubagentsThumb() {
  return (
    <ThumbCard>
      {[0, 1, 1, 2].map((depth, i) => (
        <span key={i} className="flex items-center gap-1.5" style={{ paddingInlineStart: depth * 10 }}>
          <span className="bg-muted size-2.5 rounded-full" />
          <Line className="w-1/2" />
          <span className="flex-1" />
          {i === 2 || i === 0 ? <span className="bg-warning size-1.5 rounded-full" /> : null}
        </span>
      ))}
    </ThumbCard>
  )
}

function ToolResultsThumb() {
  // The token-refresh run from demo-data: one test fails, the rest pass.
  const t = useT()
  const passed = tokenRefresh.tests - 1
  return (
    <ThumbCard>
      <span className="flex items-center gap-1.5">
        <OctagonXIcon aria-hidden="true" className="text-destructive size-3" />
        <span className="font-mono text-[9px] leading-none">{tokenRefresh.testCommand}</span>
      </span>
      <span className="bg-code ring-foreground/5 flex flex-col gap-0.5 rounded-md p-1.5 font-mono text-[8px] leading-tight ring-1">
        <span className="text-muted-foreground">✓ {t(`${passed} passed`, `${passed} 个通过`)}</span>
        <span className="text-destructive">✗ {t("1 failed", "1 个失败")}</span>
      </span>
    </ThumbCard>
  )
}

function ReasoningThumb() {
  // Folded thinking above the answer: the brain and the chevron are the pattern.
  return (
    <ThumbCard>
      <span className="text-muted-foreground flex items-center gap-1.5">
        <BrainIcon aria-hidden="true" className="size-3.5" />
        <Line className="w-1/3" />
        <ChevronRightIcon aria-hidden="true" className="size-3" />
      </span>
      <Line className="w-full" />
      <Line className="w-4/5" />
    </ThumbCard>
  )
}

function CitationsThumb() {
  return (
    <ThumbCard>
      <span className="flex items-center gap-1">
        <Line className="w-2/3" />
        <span className="bg-muted text-muted-foreground flex size-3 items-center justify-center rounded-sm text-[7px]">1</span>
      </span>
      <span className="flex items-center gap-1">
        <Line className="w-1/2" />
        <span className="bg-muted text-muted-foreground flex size-3 items-center justify-center rounded-sm text-[7px]">2</span>
      </span>
      <span className="mt-1 flex items-center gap-1.5">
        <FileTextIcon aria-hidden="true" className="text-muted-foreground size-2.5" />
        <span className="bg-muted-foreground/40 block h-1 w-1/2 rounded-full" />
      </span>
      <span className="flex items-center gap-1.5">
        <GlobeIcon aria-hidden="true" className="text-muted-foreground size-2.5" />
        <Line className="w-2/5" />
      </span>
    </ThumbCard>
  )
}

function VerificationThumb() {
  return (
    <ThumbCard>
      {[CircleCheckIcon, CircleCheckIcon, CircleDashedIcon, CircleSlashIcon].map((Icon, i) => (
        <span key={i} className="flex items-center gap-1.5">
          <Icon aria-hidden="true" className={cn("size-2.5", i < 2 ? "text-success" : "text-muted-foreground")} />
          <Line className={i % 2 ? "w-1/2" : "w-2/3"} />
        </span>
      ))}
    </ThumbCard>
  )
}

function AskingThumb() {
  return (
    <ThumbCard>
      <Line className="w-3/4" />
      {[0, 1].map((i) => (
        <span key={i} className="flex items-center gap-1.5 rounded-md border px-1.5 py-1">
          <span className={cn("border-control-edge size-2 rounded-full border", i === 0 && "border-foreground border-[3px]")} />
          <Line className="w-2/5" />
        </span>
      ))}
      <span className="flex justify-end gap-1">
        <span className="h-3 w-7 rounded-full border" />
        <span className="bg-primary h-3 w-7 rounded-full" />
      </span>
    </ThumbCard>
  )
}

function FeedbackThumb() {
  return (
    <ThumbCard>
      <Line className="w-full" />
      <Line className="w-4/5" />
      <span className="text-muted-foreground flex items-center gap-1.5">
        <CopyIcon aria-hidden="true" className="size-2.5" />
        <ThumbsUpIcon aria-hidden="true" className="size-2.5" />
        <ThumbsDownIcon aria-hidden="true" className="size-2.5" />
        <RefreshCcwIcon aria-hidden="true" className="size-2.5" />
        <span className="flex items-center text-[8px] tabular-nums">
          <ChevronLeftIcon aria-hidden="true" className="size-2.5" />2 / 2
        </span>
      </span>
    </ThumbCard>
  )
}

export const agentHeroes: Record<string, () => React.ReactNode> = {
  "context-window": ContextHero,
  subagents: SubagentsHero,
  "tool-results": ToolResultsHero,
  reasoning: ReasoningHero,
  citations: CitationsHero,
  verification: VerificationHero,
  "asking-the-user": AskingHero,
  "response-feedback": FeedbackHero,
}

export const agentArt: Record<string, () => React.ReactNode> = {
  ...contextArt,
  ...subagentArt,
  ...toolArt,
  ...reasoningArt,
  ...citationArt,
  ...verificationArt,
  ...askingArt,
  ...feedbackArt,
}

export const agentThumbs: Record<string, () => React.ReactNode> = {
  "context-window": ContextThumb,
  subagents: SubagentsThumb,
  "tool-results": ToolResultsThumb,
  reasoning: ReasoningThumb,
  citations: CitationsThumb,
  verification: VerificationThumb,
  "asking-the-user": AskingThumb,
  "response-feedback": FeedbackThumb,
}

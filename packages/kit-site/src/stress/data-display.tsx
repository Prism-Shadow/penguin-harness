import * as React from "react"
import { ArrowUpIcon, CheckCircle2Icon, CoinsIcon, MessageSquareIcon, PuzzleIcon } from "lucide-react"
import {
  AnimatedNumber,
  Badge,
  Button,
  Countdown,
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  ElapsedTime,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
  FileIcon,
  Icon,
  Image,
  ImageGrid,
  MetaLine,
  MetaLineItem,
  type RunStatus,
  SortableItem,
  SortableItemHandle,
  SortableItemLabel,
  SortableList,
  StagedProgress,
  StagedProgressStage,
  Stat,
  StatChip,
  StatDescription,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Timeline,
  TimelineBar,
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  TimelineLanes,
  TimelineTime,
  TimelineTitle,
  Toc,
  TocItem,
  TocLink,
  TocList,
  TocTitle,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  Status,
  StatusDot,
  StatusIcon,
} from "@prismshadow/penguin-kit"

import { Row, Section, type StressMeta, StressPage, useFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Data display", zh: "数据展示" },
  covers: ["description-list", "meta-line", "status", "icon", "stat", "animated-number", "elapsed-time", "tree", "file-icon", "timeline", "entity-card", "image", "stepper", "staged-progress", "toc", "sortable-list", "citation", "clamped-text"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const HASH = "7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b47f3a9c2b"
const PATH = "/Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo/packages/web/src"

type Pair = [string, string]

/* MARK: Description list */

const dlCopy = {
  normal: {
    en: {
      title: "Description list",
      pairs: [
        ["Model", "Opus 5.5"],
        ["Machine", "build-box-02"],
        ["Workspace", "~/Developer/penguin-harness"],
        ["Started", "Today at 09:41"],
      ] as Pair[],
    },
    zh: {
      title: "描述列表",
      pairs: [
        ["模型", "Opus 5.5"],
        ["机器", "build-box-02"],
        ["工作区", "~/Developer/penguin-harness"],
        ["开始时间", "今天 09:41"],
      ] as Pair[],
    },
  },
  worst: {
    en: {
      title: "Description list",
      pairs: [
        ["M", LONG_MACHINE],
        ["Requested by the account that owns this workspace", EMAIL],
        ["Workspace", PATH],
        ["Commit", HASH],
        ["🐧", "🐧🐧🐧 Ship it 发布"],
        ["Empty", ""],
      ] as Pair[],
    },
    zh: {
      title: "描述列表",
      pairs: [
        ["机", LONG_MACHINE],
        ["发起这次运行并拥有该工作区的账号", EMAIL],
        ["工作区", PATH],
        ["提交", HASH],
        ["🐧", "🐧🐧🐧 发布吧 Ship it"],
        ["空值", ""],
      ] as Pair[],
    },
  },
}

function DescriptionListSection() {
  const { pick } = useStress()
  const c = pick(dlCopy.normal, dlCopy.worst)
  const list = (props: React.ComponentProps<typeof DescriptionList>) => (
    <DescriptionList {...props}>
      {c.pairs.map(([term, details], i) => (
        <DescriptionListItem key={i}>
          <DescriptionListTerm>{term}</DescriptionListTerm>
          <DescriptionListDetails>{details || "-"}</DescriptionListDetails>
        </DescriptionListItem>
      ))}
    </DescriptionList>
  )
  return (
    <Section id="description-list" title={c.title}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {list({})}
        {list({ variant: "outline" })}
        {list({ orientation: "vertical", size: "sm" })}
      </div>
    </Section>
  )
}

/* MARK: Meta line */

const mlCopy = {
  normal: {
    en: { title: "Meta line", name: "Charts", facts: ["v2.4.1", "Installed", "Used by 3 agents in Research and Writing"] },
    zh: { title: "信息行", name: "图表", facts: ["v2.4.1", "已安装", "研究与写作中的 3 个 Agent 在用"] },
  },
  worst: {
    en: { title: "Meta line", name: LONG_MACHINE, facts: ["v2026.12.09-preview.1234567890", "Installed", `Owned by ${EMAIL}`] },
    zh: { title: "信息行", name: LONG_MACHINE, facts: ["v2026.12.09-preview.1234567890", "已安装", `所有者：${EMAIL}`] },
  },
}

function MetaLineSection() {
  const { pick } = useStress()
  const fmt = useFormat()
  const c = pick(mlCopy.normal, mlCopy.worst)
  return (
    <Section id="meta-line" title={c.title}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-lg">
            <PuzzleIcon className="text-muted-foreground size-5" />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="truncate text-sm font-medium" title={c.name}>{c.name}</div>
            <MetaLine>
              <MetaLineItem>{c.facts[0]}</MetaLineItem>
              <MetaLineItem>
                <CheckCircle2Icon className="text-success" />
                {c.facts[1]}
              </MetaLineItem>
              <MetaLineItem>{c.facts[2]}</MetaLineItem>
            </MetaLine>
          </div>
        </div>
        <Row>
          <MetaLine>
            <MetaLineItem>{fmt(1234567890)}</MetaLineItem>
          </MetaLine>
          <MetaLine className="max-w-40">
            <MetaLineItem>{c.facts[1]}</MetaLineItem>
            <MetaLineItem>{c.facts[2]}</MetaLineItem>
          </MetaLine>
        </Row>
      </div>
    </Section>
  )
}


/* MARK: Status */

const STATUSES: RunStatus[] = ["running", "pending", "success", "warning", "error", "stopped", "idle"]

const stCopy = {
  normal: {
    en: { title: "Status", custom: "Waiting for approval", machine: "build-box-02" },
    zh: { title: "状态", custom: "等待批准", machine: "build-box-02" },
  },
  worst: {
    en: { title: "Status", custom: `Waiting for ${EMAIL} to approve the command on ${LONG_MACHINE}`, machine: LONG_MACHINE },
    zh: { title: "状态", custom: `等待 ${EMAIL} 批准在 ${LONG_MACHINE} 上运行的命令`, machine: LONG_MACHINE },
  },
}

function StatusSection() {
  const { pick } = useStress()
  const c = pick(stCopy.normal, stCopy.worst)
  return (
    <Section id="status" title={c.title}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="flex flex-col gap-2">
          {STATUSES.map((s) => (
            <Status key={s} status={s} />
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {STATUSES.map((s) => (
            <Status key={s} status={s} variant="dot" />
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Status status="pending">{c.custom}</Status>
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <StatusIcon status="running" />
            <span className="min-w-0 truncate" title={c.machine}>{c.machine}</span>
            <StatusDot status="success" aria-label={c.custom} className="ms-auto" />
          </div>
        </div>
      </div>
    </Section>
  )
}

/* MARK: Icon */

const icCopy = {
  normal: {
    en: { title: "Icon", items: ["Search", "Settings", "Charts plugin", "Missing icon"] },
    zh: { title: "图标", items: ["搜索", "设置", "图表插件", "缺失的图标"] },
  },
  worst: {
    en: { title: "Icon", items: ["S", LONG_MACHINE, "Charts plugin with a very long display name that wraps", ""] },
    zh: { title: "图标", items: ["搜", LONG_MACHINE, "名字非常非常长、一定会换行的图表插件名字非常非常长", ""] },
  },
}

function IconSection() {
  const { pick } = useStress()
  const c = pick(icCopy.normal, icCopy.worst)
  const base = import.meta.env.BASE_URL
  return (
    <Section id="icon" title={c.title}>
      <ul className="grid grid-cols-1 gap-2 text-sm md:grid-cols-2">
        {[
          <Icon key="0" name="search" />,
          <Icon key="1" name="settings" />,
          <Icon key="2" src={`${base}images/plugin-mark.svg`} variant="mask" />,
          <Icon key="3" src={`${base}images/missing.svg`} variant="mask">
            <PuzzleIcon />
          </Icon>,
        ].map((icon, i) => (
          <li key={i} className="flex min-w-0 items-center gap-2">
            {icon}
            <span className="min-w-0 wrap-anywhere">{c.items[i] || "-"}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/* MARK: Stat, animated number, elapsed time */

const statCopy = {
  normal: {
    en: { title: "Stat, animated number and elapsed time", sessions: "Sessions", spend: "Spend", of: "of $50", detail: "12 more than last week", tokens: 48210, input: "Input tokens", running: "Running tests for", retry: "Retrying in" },
    zh: { title: "统计数值、动画数字与耗时", sessions: "会话", spend: "花费", of: "共 $50", detail: "比上周多 12 个", tokens: 48210, input: "输入 Token", running: "测试已运行", retry: "重试倒计时" },
  },
  worst: {
    en: { title: "Stat, animated number and elapsed time", sessions: "Sessions started by every agent in every workspace of Northwind Industries", spend: "S", of: `of $1,234,567,890.12 budgeted for ${LONG_MACHINE}`, detail: `Requested by ${EMAIL}`, tokens: 1234567890123, input: "I", running: "R", retry: "Retrying the connection to the machine in" },
    zh: { title: "统计数值、动画数字与耗时", sessions: "Northwind Industries 所有工作区里每个 Agent 启动的会话", spend: "花", of: `共 $1,234,567,890.12，预算给 ${LONG_MACHINE}`, detail: `由 ${EMAIL} 发起`, tokens: 1234567890123, input: "入", running: "跑", retry: "重新连接这台机器的倒计时" },
  },
}

function StatSection() {
  const { pick } = useStress()
  const fmt = useFormat()
  const c = pick(statCopy.normal, statCopy.worst)
  const [start] = React.useState(() => Date.now() - 3_725_000)
  const [retryAt] = React.useState(() => Date.now() + 600_000)
  return (
    <Section id="stat" title={c.title}>
      <div className="flex flex-col gap-6">
        <StatGroup>
          <Stat variant="outline">
            <StatLabel>
              <MessageSquareIcon />
              {c.sessions}
            </StatLabel>
            <StatValue>{fmt(c.tokens)}</StatValue>
            <StatDescription>{c.detail}</StatDescription>
          </Stat>
          <Stat variant="outline">
            <StatLabel>
              <CoinsIcon />
              {c.spend}
            </StatLabel>
            <StatValue>
              $42.10<StatUnit>{c.of}</StatUnit>
            </StatValue>
          </Stat>
          <Stat>
            <StatLabel>{c.input}</StatLabel>
            <StatValue>
              <AnimatedNumber value={c.tokens} />
            </StatValue>
          </Stat>
        </StatGroup>
        <Row>
          <StatChip label={c.input}>
            <ArrowUpIcon />
            {fmt(c.tokens)}
          </StatChip>
          <span className="text-sm">
            {c.running} <ElapsedTime startTime={start} className="text-muted-foreground" />
          </span>
          <span className="text-sm">
            {c.retry} <Countdown to={retryAt} />
          </span>
        </Row>
      </div>
    </Section>
  )
}

/* MARK: Tree */

const treeCopy = {
  normal: {
    en: { title: "Tree and file icon", root: "docs", dir: "release notes", files: ["0.3.0.md", "plan.md", "cover.png"] },
    zh: { title: "树与文件图标", root: "文档", dir: "发布说明", files: ["0.3.0.md", "计划.md", "封面.png"] },
  },
  worst: {
    en: { title: "Tree and file icon", root: LONG_MACHINE, dir: "a folder whose name is far too long to fit the column it sits in", files: [`${HASH}.json`, "x", "🐧🐧🐧 Ship it 发布.md"] },
    zh: { title: "树与文件图标", root: LONG_MACHINE, dir: "一个名字长到这一栏根本放不下的文件夹名字非常非常长", files: [`${HASH}.json`, "叉", "🐧🐧🐧 发布吧 Ship it.md"] },
  },
}

function TreeSection() {
  const { pick } = useStress()
  const c = pick(treeCopy.normal, treeCopy.worst)
  const dir = `${c.root}/${c.dir}`
  return (
    <Section id="tree" title={c.title}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Tree aria-label={c.title} defaultExpanded={[c.root, dir]} defaultValue={`${dir}/${c.files[0]}`} className="max-w-72 min-w-0">
          <TreeItem value={c.root}>
            <TreeItemLabel title={c.root}>
              <FileIcon type="folder" variant="color" />
              <span className="truncate">{c.root}</span>
            </TreeItemLabel>
            <TreeGroup>
              <TreeItem value={dir}>
                <TreeItemLabel title={c.dir}>
                  <FileIcon type="folder" open variant="color" />
                  <span className="truncate">{c.dir}</span>
                </TreeItemLabel>
                <TreeGroup>
                  {c.files.map((f) => (
                    <TreeItem key={f} value={`${dir}/${f}`}>
                      <TreeItemLabel title={f}>
                        <FileIcon name={f} variant="color" />
                        <span className="truncate">{f}</span>
                      </TreeItemLabel>
                    </TreeItem>
                  ))}
                </TreeGroup>
              </TreeItem>
              <TreeItem value="disabled" disabled>
                <TreeItemLabel>
                  <FileIcon name=".env" />
                  .env
                </TreeItemLabel>
              </TreeItem>
            </TreeGroup>
          </TreeItem>
        </Tree>
        <ul className="flex min-w-0 flex-col gap-2 text-sm">
          {c.files.map((f) => (
            <li key={f} className="flex min-w-0 items-center gap-2">
              <FileIcon name={f} />
              <span className="min-w-0 wrap-anywhere">{f}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

/* MARK: Timeline */

const tlCopy = {
  normal: {
    en: { title: "Timeline", events: [["Session started", "09:41", "Opus 5.5 on build-box-02."], ["Opened a pull request", "10:02", ""]], lanes: ["bash", "read_file"] },
    zh: { title: "时间线", events: [["会话开始", "09:41", "build-box-02 上的 Opus 5.5。"], ["创建了拉取请求", "10:02", ""]], lanes: ["bash", "read_file"] },
  },
  worst: {
    en: { title: "Timeline", events: [[`Ran a shell command on ${LONG_MACHINE} that was requested by ${EMAIL}`, "Yesterday at 23:59:59", PATH], ["X", "", ""]], lanes: [LONG_MACHINE, "🐧"] },
    zh: { title: "时间线", events: [[`在 ${LONG_MACHINE} 上运行了由 ${EMAIL} 发起的 Shell 命令`, "昨天 23:59:59", PATH], ["叉", "", ""]], lanes: [LONG_MACHINE, "🐧"] },
  },
}

function TimelineSection() {
  const { pick } = useStress()
  const c = pick(tlCopy.normal, tlCopy.worst)
  return (
    <Section id="timeline" title={c.title}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Timeline>
          {c.events.map(([title, time, description], i) => (
            <TimelineItem key={i}>
              <TimelineIndicator />
              <TimelineContent>
                <TimelineHeader>
                  <TimelineTitle>{title}</TimelineTitle>
                  {time ? <TimelineTime>{time}</TimelineTime> : null}
                </TimelineHeader>
                {description ? <TimelineDescription>{description}</TimelineDescription> : null}
              </TimelineContent>
            </TimelineItem>
          ))}
        </Timeline>
        <TimelineLanes className="min-w-0 [--timeline-surface:var(--background)] [--timeline-width:32rem]">
          {c.lanes.map((lane, i) => (
            <TimelineLane key={i}>
              <TimelineLaneLabel>{lane}</TimelineLaneLabel>
              <TimelineLaneTrack>
                <TimelineBar start={i * 0.2} end={i * 0.2 + 0.5} aria-label={lane} title={lane} />
                <TimelineBar start={0.8} end={1} variant="live" aria-label={lane} />
              </TimelineLaneTrack>
            </TimelineLane>
          ))}
        </TimelineLanes>
      </div>
    </Section>
  )
}

/* MARK: Entity card */

const ecCopy = {
  normal: {
    en: { title: "Entity card", name: "Charts", description: "Draws bar, line and pie charts from data in the conversation.", version: "v2.4.1", used: "Used by 3 agents", tags: ["Charts", "Data"], action: "Configure" },
    zh: { title: "实体卡片", name: "图表", description: "根据对话中的数据绘制柱状图、折线图和饼图。", version: "v2.4.1", used: "3 个 Agent 在用", tags: ["图表", "数据"], action: "配置" },
  },
  worst: {
    en: { title: "Entity card", name: LONG_MACHINE, description: `Maintained by ${EMAIL}. Draws every chart, table, diagram and dashboard you could possibly want from any data anywhere in any conversation, forever.`, version: "v2026.12.09-preview.1234567890", used: "Used by 1,234,567 agents", tags: ["🐧", "A very long tag name that will not fit"], action: "Configure this plugin for every agent" },
    zh: { title: "实体卡片", name: LONG_MACHINE, description: `由 ${EMAIL} 维护。可以根据任何对话中的任何数据绘制你想要的每一种图表、表格、示意图和仪表盘，永远如此。`, version: "v2026.12.09-preview.1234567890", used: "1,234,567 个 Agent 在用", tags: ["🐧", "一个非常非常长放不下的标签名"], action: "为所有 Agent 配置这个插件" },
  },
}

function EntityCardSection() {
  const { pick } = useStress()
  const c = pick(ecCopy.normal, ecCopy.worst)
  return (
    <Section id="entity-card" title={c.title}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {[0, 1].map((i) => (
          <EntityCard key={i}>
            <EntityCardMedia>
              <PuzzleIcon />
            </EntityCardMedia>
            <EntityCardContent>
              <EntityCardTitle render={<a href="#entity-card" />}>{c.name}</EntityCardTitle>
              <EntityCardDescription>{c.description}</EntityCardDescription>
              <EntityCardFooter>
                {i === 0 ? (
                  <MetaLine>
                    <MetaLineItem>{c.version}</MetaLineItem>
                    <MetaLineItem>{c.used}</MetaLineItem>
                  </MetaLine>
                ) : (
                  c.tags.map((t) => (
                    <Badge key={t} variant="secondary">
                      {t}
                    </Badge>
                  ))
                )}
              </EntityCardFooter>
            </EntityCardContent>
            <EntityCardActions>
              <Button variant="outline" size="sm">
                {c.action}
              </Button>
            </EntityCardActions>
          </EntityCard>
        ))}
      </div>
    </Section>
  )
}

/* MARK: Image */

const imgCopy = {
  normal: {
    en: { title: "Image", alt: "Ice shelf" },
    zh: { title: "图片", alt: "冰架" },
  },
  worst: {
    en: { title: "Image", alt: `Screenshot of ${LONG_MACHINE}` },
    zh: { title: "图片", alt: `${LONG_MACHINE} 的截图` },
  },
}

function ImageSection() {
  const { pick, worst } = useStress()
  const c = pick(imgCopy.normal, imgCopy.worst)
  const base = import.meta.env.BASE_URL
  const src = worst ? `${base}images/missing.png` : `${base}images/ice-shelf.svg`
  return (
    <Section id="image" title={c.title}>
      <div className="flex flex-wrap items-start gap-4">
        <Image src={src} alt={c.alt} className="aspect-video w-64" />
        <Image src={src} alt={c.alt} className="size-16" />
        <Image src={`${base}images/missing.png`} alt={c.alt} className="size-10" />
        <ImageGrid className="aspect-square w-40">
          {Array.from({ length: worst ? 7 : 3 }, (_, i) => (
            <Image key={i} src={i % 2 ? `${base}avatars/02.png` : src} alt={c.alt} />
          ))}
        </ImageGrid>
      </div>
    </Section>
  )
}

/* MARK: Stepper */

const stepCopy = {
  normal: {
    en: { title: "Stepper and staged progress", steps: ["Connect", "Install", "Choose a model"], description: "84.2 MB of 120 MB", stage: "Downloading" },
    zh: { title: "步骤条与分段进度", steps: ["连接", "安装", "选择模型"], description: "已下载 84.2 MB，共 120 MB", stage: "下载中" },
  },
  worst: {
    en: { title: "Stepper and staged progress", steps: [`Connect to ${LONG_MACHINE}`, "I", "Choose a default model for every agent in Northwind Industries Holdings"], description: `Requested by ${EMAIL}`, stage: "Downloading the runtime and every model it needs" },
    zh: { title: "步骤条与分段进度", steps: [`连接到 ${LONG_MACHINE}`, "装", "为 Northwind Industries Holdings 的每个 Agent 选择默认模型"], description: `由 ${EMAIL} 发起`, stage: "正在下载运行时和它需要的所有模型" },
  },
}

function StepperSection() {
  const { pick } = useStress()
  const c = pick(stepCopy.normal, stepCopy.worst)
  const steps = (orientation: "horizontal" | "vertical") => (
    <Stepper value={1} orientation={orientation} className="min-w-0">
      {c.steps.map((title, i) => (
        <StepperItem key={i} status={orientation === "vertical" && i === 2 ? "error" : undefined}>
          <StepperIndicator />
          <StepperContent>
            <StepperTitle>{title}</StepperTitle>
            {orientation === "vertical" && i === 1 ? <StepperDescription>{c.description}</StepperDescription> : null}
          </StepperContent>
        </StepperItem>
      ))}
    </Stepper>
  )
  return (
    <Section id="stepper" title={c.title}>
      <div className="flex flex-col gap-6">
        {steps("horizontal")}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {steps("vertical")}
          <div className="flex min-w-0 flex-col gap-2 text-sm">
            <span className="wrap-break-word">{c.stage}</span>
            <StagedProgress value={1} stageValue={0.7} aria-label={c.title} aria-valuetext={c.stage}>
              <StagedProgressStage />
              <StagedProgressStage weight={3} />
              <StagedProgressStage />
            </StagedProgress>
            <StagedProgress value={1} status="stopped" aria-label={c.title}>
              {Array.from({ length: 12 }, (_, i) => (
                <StagedProgressStage key={i} />
              ))}
            </StagedProgress>
          </div>
        </div>
      </div>
    </Section>
  )
}

/* MARK: Toc */

const tocCopy = {
  normal: {
    en: { title: "Table of contents", items: ["Install", "Configure", "Models", "Run your first session"] },
    zh: { title: "目录", items: ["安装", "配置", "模型", "运行第一个会话"] },
  },
  worst: {
    en: { title: "Table of contents", items: [`Connect to ${LONG_MACHINE}`, "I", `Ask ${EMAIL}`, "Choose a default model for every agent in Northwind Industries Holdings"] },
    zh: { title: "目录", items: [`连接到 ${LONG_MACHINE}`, "装", `询问 ${EMAIL}`, "为 Northwind Industries Holdings 的每个 Agent 选择默认模型"] },
  },
}

function TocSection() {
  const { pick } = useStress()
  const c = pick(tocCopy.normal, tocCopy.worst)
  return (
    <Section id="toc" title={c.title}>
      <Toc value="stress-toc-1" aria-label={c.title} className="w-56 max-w-full">
        <TocTitle />
        <TocList>
          {c.items.map((item, i) => (
            <TocItem key={i} level={i === 2 ? 3 : 2}>
              <TocLink href={`#stress-toc-${i}`}>{item}</TocLink>
            </TocItem>
          ))}
        </TocList>
      </Toc>
    </Section>
  )
}

/* MARK: Sortable List */

function SortableListSection() {
  const { pick, lang } = useStress()
  const title = lang === "zh" ? "可排序列表" : "Sortable list"
  const c = pick(tocCopy.normal, tocCopy.worst)
  const [order, setOrder] = React.useState(["0", "1", "2", "3"])
  return (
    <Section id="sortable-list" title={title}>
      <SortableList value={order} onValueChange={setOrder} aria-label={title} className="w-full max-w-sm">
        {order.map((id) => (
          <SortableItem key={id} value={id}>
            <SortableItemHandle />
            <SortableItemLabel>{c.items[Number(id)]}</SortableItemLabel>
          </SortableItem>
        ))}
      </SortableList>
    </Section>
  )
}

/* MARK: Citation */

function CitationSection() {
  const { pick, worst, lang } = useStress()
  const c = pick(tocCopy.normal, tocCopy.worst)
  return (
    <Section id="citation" title={lang === "zh" ? "引用" : "Citation"}>
      <p className="max-w-md text-sm leading-6">
        {c.items[3]}
        {Array.from({ length: worst ? 3 : 1 }, (_, i) => (
          <Citation key={i} index={worst ? 100 + i : i + 1} href={`https://${LONG_MACHINE}.example.com/a/very/long/path`} defaultOpen={i === 0}>
            <CitationTrigger />
            <CitationContent side="bottom">
              <CitationSource />
              <CitationTitle>{c.items[0]}</CitationTitle>
              <CitationDescription>{`${c.items[3]} ${c.items[2]} ${c.items[0]}`}</CitationDescription>
            </CitationContent>
          </Citation>
        ))}
        {c.items[1]}
      </p>
      <div className="h-48" />
    </Section>
  )
}

/* MARK: Clamped Text */

function ClampedTextSection() {
  const { pick, lang } = useStress()
  const c = pick(tocCopy.normal, tocCopy.worst)
  const text = [c.items[0], c.items[2], c.items[3], c.items[0], c.items[3]].join(" ")
  return (
    <Section id="clamped-text" title={lang === "zh" ? "折叠文本" : "Clamped text"}>
      <div className="grid gap-6 sm:grid-cols-2">
        <ClampedText lines={2} className="min-w-0 text-sm">
          <ClampedTextContent>{text}</ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
        <ClampedText lines={1} defaultOpen className="min-w-0 text-sm">
          <ClampedTextContent>{text}</ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
      </div>
    </Section>
  )
}

export default function DataDisplayStress() {
  return (
    <StressPage name="data-display" meta={meta}>
      <DescriptionListSection />
      <MetaLineSection />
      <StatusSection />
      <IconSection />
      <StatSection />
      <TreeSection />
      <TimelineSection />
      <EntityCardSection />
      <ImageSection />
      <StepperSection />
      <TocSection />
      <SortableListSection />
      <CitationSection />
      <ClampedTextSection />
    </StressPage>
  )
}

import * as React from "react"
import { CircleCheckIcon, FolderGit2Icon, InfoIcon, OctagonXIcon, PlusIcon, ServerIcon, TriangleAlertIcon } from "lucide-react"
import {
  Alert,
  AlertAction,
  AlertBanner,
  UsageBar,
  UsageBarLegend,
  UsageBarTrack,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Progress,
  ProgressLabel,
  ProgressValue,
  Skeleton,
  toast,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Feedback", zh: "反馈" },
  covers: ["alert", "toast", "progress", "usage-bar", "skeleton", "empty"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const PATH = "/Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo/packages/agent-runtime"

// `details`: the action opens the full text in a dialog. A toast clamps its title at 3 lines and its
// description at 4 (DESIGN.md §Long content), so a long error keeps its detail behind the action.
type ToastSpec = { type?: "success" | "error" | "info" | "warning" | "loading"; title: string; description?: string; action?: string; details?: boolean; progress?: number }

const normal = {
  en: {
    sections: {
      alerts: "Alerts",
      toastOne: "Toast with an action",
      toastError: "Error toast",
      toastStack: "Toast stack",
      toastProgress: "Progress toast",
      progress: "Progress",
      skeleton: "Skeleton",
      empty: "Empty states",
    },
    alerts: [
      { variant: "default", title: "New model available", description: "Claude Opus 5.5 is ready for new sessions.", action: "Try it" },
      { variant: "info", title: "Sessions sync every 30 seconds", description: "Changes on other machines show up here shortly.", action: "" },
      { variant: "success", title: "build-box-02 is connected", description: "Sessions can run there now.", action: "" },
      { variant: "warning", title: "Weekly budget at 80%", description: "New sessions pause when it runs out on Monday.", action: "Raise limit" },
      { variant: "destructive", title: "gpu-runner went offline", description: "2 sessions stopped. Reconnect the machine to resume them.", action: "Reconnect" },
    ],
    toastOne: { type: "success", title: "Session archived", description: "Fix flaky e2e in session list", action: "Undo" } as ToastSpec,
    toastError: { type: "error", title: "Couldn't reach build-box-02", description: "SSH timed out after 30 seconds.", action: "Retry" } as ToastSpec,
    toastProgress: { title: "Uploading the workspace", description: "45 of 120 files", progress: 37.5 } as ToastSpec,
    toastStack: [
      { type: "info", title: "Opus 5.5 is now the default model" },
      { type: "warning", title: "Weekly budget at 80%" },
      { type: "loading", title: "Connecting to build-box-02…" },
    ] as ToastSpec[],
    progress: [
      { label: "Context window", value: 62 },
      { label: "Weekly budget", value: 38 },
      { label: "Indexing penguin-harness", value: null as number | null },
    ],
    empty: [
      { icon: "folder", title: "No projects yet", description: "Add a folder and agents can start working in it.", primary: "Add project", secondary: "Clone a repository" },
      { icon: "server", title: "No machines", description: "Connect a machine over SSH to run sessions on it.", primary: "Connect machine", secondary: "" },
    ],
  },
  zh: {
    sections: {
      alerts: "提示条",
      toastOne: "带操作的通知",
      toastError: "错误通知",
      toastStack: "通知堆叠",
      toastProgress: "进度通知",
      progress: "进度",
      skeleton: "骨架屏",
      empty: "空状态",
    },
    alerts: [
      { variant: "default", title: "有新模型可用", description: "Claude Opus 5.5 已可用于新会话。", action: "试试" },
      { variant: "info", title: "会话每 30 秒同步一次", description: "其他机器上的改动很快会出现在这里。", action: "" },
      { variant: "success", title: "build-box-02 已连接", description: "现在可以在这台机器上运行会话了。", action: "" },
      { variant: "warning", title: "本周预算已用 80%", description: "预算用完后，新会话会暂停到周一。", action: "提高上限" },
      { variant: "destructive", title: "gpu-runner 已离线", description: "2 个会话已停止。重新连接这台机器即可继续。", action: "重新连接" },
    ],
    toastOne: { type: "success", title: "会话已归档", description: "修复会话列表中不稳定的 e2e 测试", action: "撤销" } as ToastSpec,
    toastError: { type: "error", title: "无法连接 build-box-02", description: "SSH 在 30 秒后超时。", action: "重试" } as ToastSpec,
    toastProgress: { title: "正在上传工作区", description: "已上传 45／120 个文件", progress: 37.5 } as ToastSpec,
    toastStack: [
      { type: "info", title: "Opus 5.5 现在是默认模型" },
      { type: "warning", title: "本周预算已用 80%" },
      { type: "loading", title: "正在连接 build-box-02…" },
    ] as ToastSpec[],
    progress: [
      { label: "上下文窗口", value: 62 },
      { label: "每周预算", value: 38 },
      { label: "正在索引 penguin-harness", value: null as number | null },
    ],
    empty: [
      { icon: "folder", title: "还没有项目", description: "添加一个文件夹，Agent 就可以在里面工作。", primary: "添加项目", secondary: "克隆仓库" },
      { icon: "server", title: "没有机器", description: "通过 SSH 连接一台机器，就能在上面运行会话。", primary: "连接机器", secondary: "" },
    ],
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    alerts: [
      { variant: "default", title: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context is available", description: "", action: "Try it in a new session on build-box-02" },
      { variant: "info", title: "i", description: `Synced 1,234,567 sessions from ${EMAIL}.`, action: "" },
      { variant: "success", title: `${LONG_MACHINE} is connected`, description: "", action: "" },
      { variant: "warning", title: "⚠️ Weekly budget at 100% for Northwind Industries Holdings (EMEA, APAC and Americas)", description: "New sessions pause until Monday at 00:00 UTC. Ask an admin to raise the limit or move sessions to a local model.", action: "Raise" },
      { variant: "destructive", title: "Couldn't write the file", description: `EACCES: permission denied, open '${PATH}/src/tools/shell/__fixtures__/output.log'`, action: "Open folder in Finder" },
    ],
    toastOne: { type: "success", title: `Archived “Refactor every settings form in packages/web to use the new Field component on ${LONG_MACHINE}”`, description: "", action: "Undo archive" },
    toastError: { type: "error", title: `Couldn't reach ${LONG_MACHINE}`, description: `ssh: connect to host ${LONG_MACHINE}.eu-central-1.compute.internal port 22: Operation timed out after 1,234,567 ms. Ask ${EMAIL} to check the firewall.`, action: "Details", details: true },
    toastProgress: { title: `Uploading 1,234,567 files from ${PATH} to ${LONG_MACHINE}`, description: `1,234,566 of 1,234,567 files, 98.7 GB of 98.7 GB`, progress: 99.99 },
    toastStack: [
      { type: "info", title: "i" },
      { type: "warning", title: "⚠️ 1,234,567 tool calls are waiting for approval" },
      { type: "loading", title: `Connecting to ${LONG_MACHINE}…` },
    ],
    progress: [
      { label: "Context window used by this session, including cached system prompt and tool results", value: 100 },
      { label: "B", value: 0 },
      { label: `Indexing ${PATH}`, value: null },
    ],
    empty: [
      { icon: "folder", title: "No projects in Northwind Industries Holdings (EMEA, APAC and Americas) match “northwind-industries-holdings-agent-runtime-monorepo-2026”", description: "", primary: "Add a project from a folder on this Mac", secondary: "Clone a repository from GitHub, GitLab or Bitbucket" },
      { icon: "server", title: "∅", description: `Connect a machine over SSH. Ask ${EMAIL} for access.`, primary: "Connect", secondary: "" },
    ],
  },
  zh: {
    ...normal.zh,
    alerts: [
      { variant: "default", title: "claude-opus-5-5-20261201-preview-extended-thinking-1m-context 已可用", description: "", action: "在 build-box-02 上新建会话试试" },
      { variant: "info", title: "息", description: `已从 ${EMAIL} 同步 1,234,567 个会话。`, action: "" },
      { variant: "success", title: `${LONG_MACHINE} 已连接`, description: "", action: "" },
      { variant: "warning", title: "⚠️ Northwind Industries Holdings（欧洲、亚太和美洲区）本周预算已用 100%", description: "新会话会暂停到周一 00:00 UTC。请管理员提高上限，或把会话改用本地模型。", action: "提高" },
      { variant: "destructive", title: "无法写入文件", description: `EACCES: permission denied, open '${PATH}/src/tools/shell/__fixtures__/output.log'`, action: "在访达中打开文件夹" },
    ],
    toastOne: { type: "success", title: `已归档「在 ${LONG_MACHINE} 上把 packages/web 里的所有设置表单改成新的 Field 组件」`, description: "", action: "撤销归档" },
    toastError: { type: "error", title: `无法连接 ${LONG_MACHINE}`, description: `ssh: connect to host ${LONG_MACHINE}.eu-central-1.compute.internal port 22: 1,234,567 毫秒后超时。请让 ${EMAIL} 检查防火墙。`, action: "查看详情", details: true },
    toastProgress: { title: `正在把 ${PATH} 里的 1,234,567 个文件上传到 ${LONG_MACHINE}`, description: `已上传 1,234,566／1,234,567 个文件，98.7 GB／98.7 GB`, progress: 99.99 },
    toastStack: [
      { type: "info", title: "息" },
      { type: "warning", title: "⚠️ 1,234,567 个工具调用正在等待批准" },
      { type: "loading", title: `正在连接 ${LONG_MACHINE}…` },
    ],
    progress: [
      { label: "此会话占用的上下文窗口，包括缓存的系统提示词和工具结果", value: 100 },
      { label: "预", value: 0 },
      { label: `正在索引 ${PATH}`, value: null },
    ],
    empty: [
      { icon: "folder", title: "Northwind Industries Holdings（欧洲、亚太和美洲区）中没有与「northwind-industries-holdings-agent-runtime-monorepo-2026」匹配的项目", description: "", primary: "从这台 Mac 上的文件夹添加项目", secondary: "从 GitHub、GitLab 或 Bitbucket 克隆仓库" },
      { icon: "server", title: "∅", description: `通过 SSH 连接一台机器。请向 ${EMAIL} 申请权限。`, primary: "连接", secondary: "" },
    ],
  },
}

const alertIcons = {
  default: InfoIcon,
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  destructive: OctagonXIcon,
} as const

/** Adds the toasts once per frame (StrictMode runs effects twice), kept open until closed. */
let shown = false
function usageItems(lang: "en" | "zh", worst: boolean) {
  const zh = lang === "zh"
  if (!worst)
    return [
      { key: "s", label: zh ? "会话" : "Sessions", value: 18.4, display: "18.4 GB" },
      { key: "m", label: zh ? "模型" : "Models", value: 9.1, display: "9.1 GB" },
      { key: "l", label: zh ? "日志" : "Logs", value: 1.2, display: "1.2 GB" },
    ]
  return [
    { key: "s", label: zh ? `${LONG_MACHINE} 上的会话记录` : `Session transcripts on ${LONG_MACHINE}`, value: 1_234_567, display: "1,234,567 GB" },
    { key: "z", label: zh ? "空" : "Empty", value: 0, display: "0 B" },
    { key: "x", label: "x", value: 1, display: "1 B" },
    { key: "p", label: PATH, value: 2, display: "2 B" },
    { key: "e", label: "🧊", value: 3, display: "3 B" },
    { key: "f", label: zh ? "缓存" : "Cache", value: 4, display: "4 B" },
    { key: "g", label: zh ? "其他" : "Other", value: 5, display: "5 B" },
  ]
}

function Toasts({ specs }: { specs: ToastSpec[] }) {
  const [details, setDetails] = React.useState<ToastSpec | null>(null)
  React.useEffect(() => {
    if (shown) return
    shown = true
    for (const s of specs) {
      if (s.progress !== undefined) {
        toast.progress(s.title, { progress: s.progress, description: s.description })
        continue
      }
      toast.add({
        type: s.type,
        title: s.title,
        description: s.description || undefined,
        timeout: 0,
        actionProps: s.action
          ? { children: s.action, onClick: s.details ? () => setDetails(s) : undefined }
          : undefined,
      })
    }
  }, [specs])
  return (
    <Dialog open={details !== null} onOpenChange={(open) => !open && setDetails(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{details?.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{details?.description}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}

export default function FeedbackStress() {
  const { pick, lang, worst: isWorst } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="feedback" meta={meta}>
      <Section id="alerts" title={c.sections.alerts}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {c.alerts.map((a, i) => {
            const Icon = alertIcons[a.variant as keyof typeof alertIcons]
            return (
              <Alert key={i} variant={a.variant as keyof typeof alertIcons}>
                <Icon />
                <AlertTitle>{a.title}</AlertTitle>
                {a.description ? <AlertDescription>{a.description}</AlertDescription> : null}
                {a.action ? (
                  <AlertAction>
                    <Button size="xs" variant={a.variant === "destructive" ? "destructive" : "outline"}>
                      {a.action}
                    </Button>
                  </AlertAction>
                ) : null}
              </Alert>
            )
          })}
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border">
          {c.alerts.slice(0, 2).map((a, i) => {
            const Icon = alertIcons[a.variant as keyof typeof alertIcons]
            return (
              <AlertBanner key={i} variant={a.variant as keyof typeof alertIcons}>
                <Icon />
                <AlertDescription>{a.description || a.title}</AlertDescription>
                {a.action ? (
                  <AlertAction>
                    <Button size="xs" variant="outline">
                      {a.action}
                    </Button>
                  </AlertAction>
                ) : null}
              </AlertBanner>
            )
          })}
        </div>
      </Section>

      <Section id="usage-bar" title={lang === "zh" ? "用量条" : "Usage bar"}>
        <UsageBar label={lang === "zh" ? "存储用量" : "Storage used"} max={isWorst ? undefined : 64} items={usageItems(lang, isWorst)}>
          <UsageBarTrack />
          <UsageBarLegend />
        </UsageBar>
      </Section>

      <Section id="toast-one" title={c.sections.toastOne} frame height={320}>
        <Toasts specs={[c.toastOne]} />
      </Section>
      <Section id="toast-error" title={c.sections.toastError} frame height={420}>
        <Toasts specs={[c.toastError]} />
      </Section>
      <Section id="toast-progress" title={c.sections.toastProgress} frame height={420}>
        <Toasts specs={[c.toastProgress]} />
      </Section>
      <Section id="toast-stack" title={c.sections.toastStack} frame height={240}>
        <Toasts specs={c.toastStack} />
      </Section>

      <Section id="progress" title={c.sections.progress}>
        <div className="flex max-w-md flex-col gap-6">
          {c.progress.map((p, i) => (
            <Progress key={i} value={p.value} locale={lang === "zh" ? "zh-CN" : "en"}>
              <ProgressLabel>{p.label}</ProgressLabel>
              <ProgressValue />
            </Progress>
          ))}
        </div>
      </Section>

      <Section id="skeleton" title={c.sections.skeleton}>
        <div className="flex flex-col gap-6">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
          <div className="flex flex-col gap-2 rounded-xl border p-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
      </Section>

      <Section id="empty" title={c.sections.empty}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {c.empty.map((e, i) => (
            <Empty key={i} className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">{e.icon === "folder" ? <FolderGit2Icon /> : <ServerIcon />}</EmptyMedia>
                <EmptyTitle>{e.title}</EmptyTitle>
                {e.description ? <EmptyDescription>{e.description}</EmptyDescription> : null}
              </EmptyHeader>
              <EmptyContent>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button>
                    <PlusIcon />
                    {e.primary}
                  </Button>
                  {e.secondary ? <Button variant="outline">{e.secondary}</Button> : null}
                </div>
              </EmptyContent>
            </Empty>
          ))}
        </div>
      </Section>
    </StressPage>
  )
}

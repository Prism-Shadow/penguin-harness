import { TriangleAlertIcon } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Dialogs and sheets", zh: "对话框与侧边面板" },
  covers: ["dialog", "alert-dialog", "sheet"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const PATH =
  "/Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo/packages/agent-runtime"

const normal = {
  en: {
    sections: { dialog: "Dialog", alert: "Alert dialog", sheet: "Sheet" },
    open: "Open",
    dialog: {
      title: "Connect a machine",
      description: "Sessions can run on this machine once it is connected over SSH.",
      host: "Host",
      hostValue: "build-box-02.local",
      user: "User",
      userValue: "lena",
      dir: "Working directory",
      dirValue: "~/Developer",
      dirHint: "Agents start here unless the project sets its own.",
      cancel: "Cancel",
      submit: "Connect",
    },
    alert: {
      title: "Remove build-box-02?",
      description: "Sessions running there stop now. You can add the machine again later.",
      cancel: "Cancel",
      action: "Remove machine",
    },
    sheet: {
      title: "Session details",
      description: "Fix flaky e2e in session list",
      rows: [
        ["Status", "Waiting for approval"],
        ["Model", "Claude Sonnet 5.5"],
        ["Machine", "build-box-02"],
        ["Branch", "fix/session-list-e2e"],
        ["Started", "8 minutes ago"],
        ["Tokens", "48,210"],
      ],
      close: "Close",
      stop: "Stop session",
    },
  },
  zh: {
    sections: { dialog: "对话框", alert: "确认对话框", sheet: "侧边面板" },
    open: "打开",
    dialog: {
      title: "连接机器",
      description: "通过 SSH 连接后，会话就可以在这台机器上运行。",
      host: "主机",
      hostValue: "build-box-02.local",
      user: "用户",
      userValue: "lena",
      dir: "工作目录",
      dirValue: "~/Developer",
      dirHint: "除非项目另行设置，Agent 会从这里开始工作。",
      cancel: "取消",
      submit: "连接",
    },
    alert: {
      title: "移除 build-box-02？",
      description: "在这台机器上运行的会话会立即停止。之后可以重新添加这台机器。",
      cancel: "取消",
      action: "移除机器",
    },
    sheet: {
      title: "会话详情",
      description: "修复会话列表中不稳定的 e2e 测试",
      rows: [
        ["状态", "等待批准"],
        ["模型", "Claude Sonnet 5.5"],
        ["机器", "build-box-02"],
        ["分支", "fix/session-list-e2e"],
        ["开始于", "8 分钟前"],
        ["Token", "48,210"],
      ],
      close: "关闭",
      stop: "停止会话",
    },
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    dialog: {
      title: `Connect ${LONG_MACHINE} to Northwind Industries Holdings (EMEA, APAC and Americas)`,
      description: "",
      host: "H",
      hostValue: `${LONG_MACHINE}.eu-central-1.compute.internal`,
      user: "User",
      userValue: EMAIL,
      dir: "Working directory for every agent session started on this machine",
      dirValue: PATH,
      dirHint: `Resolved to ${PATH}/node_modules/.pnpm/@base-ui+react@1.6.0/node_modules`,
      cancel: "No",
      submit: "Connect and run the 1,234,567-file index now",
    },
    alert: {
      title: `Remove ${LONG_MACHINE}?`,
      description: `1,234,567 sessions running there stop now, including the ones started by ${EMAIL}. 🚨 Unsaved work in ${PATH} is lost.`,
      cancel: "Keep it",
      action: "Remove machine and stop all 1,234,567 sessions",
    },
    sheet: {
      title: "Session details for the refactor of every settings form in packages/web",
      description: "",
      rows: [
        ["Status", `Waiting for approval from ${EMAIL}`],
        ["Model", "claude-opus-5-5-20261201-preview-extended-thinking-1m-context"],
        ["Machine", LONG_MACHINE],
        ["Branch", "feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field"],
        ["Started", "—"],
        ["Tokens", "1,234,567,890"],
        ["Directory", PATH],
        ["🐧", "企鹅"],
      ],
      close: "Close",
      stop: "Stop session and discard 1,234,567 queued tool calls",
    },
  },
  zh: {
    ...normal.zh,
    dialog: {
      title: `把 ${LONG_MACHINE} 连接到 Northwind Industries Holdings（欧洲、亚太和美洲区）`,
      description: "",
      host: "主",
      hostValue: `${LONG_MACHINE}.eu-central-1.compute.internal`,
      user: "用户",
      userValue: EMAIL,
      dir: "在这台机器上启动的每个 Agent 会话所用的工作目录",
      dirValue: PATH,
      dirHint: `解析为 ${PATH}/node_modules/.pnpm/@base-ui+react@1.6.0/node_modules`,
      cancel: "否",
      submit: "连接并立即索引 1,234,567 个文件",
    },
    alert: {
      title: `移除 ${LONG_MACHINE}？`,
      description: `在这台机器上运行的 1,234,567 个会话会立即停止，包括 ${EMAIL} 启动的会话。🚨 ${PATH} 中未保存的改动会丢失。`,
      cancel: "保留",
      action: "移除机器并停止全部 1,234,567 个会话",
    },
    sheet: {
      title: "重构 packages/web 中所有设置表单的会话详情",
      description: "",
      rows: [
        ["状态", `等待 ${EMAIL} 批准`],
        ["模型", "claude-opus-5-5-20261201-preview-extended-thinking-1m-context"],
        ["机器", LONG_MACHINE],
        ["分支", "feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field"],
        ["开始于", "—"],
        ["Token", "1,234,567,890"],
        ["目录", PATH],
        ["🐧", "企鹅"],
      ],
      close: "关闭",
      stop: "停止会话并丢弃 1,234,567 个排队中的工具调用",
    },
  },
}

export default function OverlaysStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  const d = c.dialog
  return (
    <StressPage name="overlays" meta={meta}>
      <Section id="dialog" title={c.sections.dialog} frame height={640}>
        <Dialog open>
          <DialogTrigger render={<Button variant="outline" />}>{c.open}</DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{d.title}</DialogTitle>
              {d.description ? <DialogDescription>{d.description}</DialogDescription> : null}
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="o-host">{d.host}</FieldLabel>
                <Input id="o-host" defaultValue={d.hostValue} />
              </Field>
              <Field>
                <FieldLabel htmlFor="o-user">{d.user}</FieldLabel>
                <Input id="o-user" defaultValue={d.userValue} />
              </Field>
              <Field>
                <FieldLabel htmlFor="o-dir">{d.dir}</FieldLabel>
                <Input id="o-dir" defaultValue={d.dirValue} />
                <FieldDescription>{d.dirHint}</FieldDescription>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{d.cancel}</DialogClose>
              <Button>{d.submit}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Section>

      <Section id="alert" title={c.sections.alert} frame height={480}>
        <AlertDialog open>
          <AlertDialogTrigger render={<Button variant="outline" />}>{c.open}</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogMedia>
                <TriangleAlertIcon />
              </AlertDialogMedia>
              <AlertDialogTitle>{c.alert.title}</AlertDialogTitle>
              <AlertDialogDescription>{c.alert.description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{c.alert.cancel}</AlertDialogCancel>
              <AlertDialogAction variant="destructive">{c.alert.action}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Section>

      <Section id="sheet" title={c.sections.sheet} frame height={640}>
        <Sheet open>
          <SheetTrigger render={<Button variant="outline" />}>{c.open}</SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{c.sheet.title}</SheetTitle>
              {c.sheet.description ? <SheetDescription>{c.sheet.description}</SheetDescription> : null}
            </SheetHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 px-4 text-sm">
              {c.sheet.rows.map(([k, v], i) => (
                <div key={i} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 [overflow-wrap:anywhere]">{i === 0 ? <Badge variant="warning">{v}</Badge> : v}</dd>
                </div>
              ))}
            </dl>
            <SheetFooter>
              <Button variant="destructive">{c.sheet.stop}</Button>
              <SheetClose render={<Button variant="outline" />}>{c.sheet.close}</SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </Section>
    </StressPage>
  )
}

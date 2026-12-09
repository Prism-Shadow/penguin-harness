import { ArchiveIcon, CopyIcon, GitBranchIcon, MoreHorizontalIcon, PencilIcon, ShareIcon, TrashIcon } from "lucide-react"
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Field,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Menus, popovers and tooltips", zh: "菜单、弹出层与提示" },
  covers: ["dropdown-menu", "popover", "tooltip"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const LINK = "https://penguin.ooo/s/northwind-industries-holdings/7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b47f3a9c2b8e1d"

const normal = {
  en: {
    sections: { menu: "Dropdown menu with a submenu", popover: "Popover", tooltip: "Tooltips" },
    actions: "Session actions",
    label: "Fix flaky e2e in session list",
    rename: "Rename",
    duplicate: "Duplicate",
    branch: "Continue on a new branch",
    moveTo: "Move to machine",
    machines: ["This Mac", "build-box-02", "gpu-runner"],
    show: "Show",
    showItems: ["Tool calls", "Thinking", "Token usage"],
    archive: "Archive",
    delete: "Delete session",
    popover: {
      trigger: "Share",
      title: "Share this session",
      description: "Anyone with the link can read the transcript. They can't send messages.",
      link: "https://penguin.ooo/s/k3x9q2",
      copy: "Copy link",
      allowReplies: "Let viewers fork it",
    },
    tooltips: [
      { trigger: "Archive", tip: "Archive session" },
      { trigger: "Branch", tip: "Continue on a new branch" },
      { trigger: "Delete", tip: "Delete (⌫)" },
    ],
  },
  zh: {
    sections: { menu: "带子菜单的下拉菜单", popover: "弹出层", tooltip: "提示" },
    actions: "会话操作",
    label: "修复会话列表中不稳定的 e2e 测试",
    rename: "重命名",
    duplicate: "复制",
    branch: "在新分支上继续",
    moveTo: "移到机器",
    machines: ["这台 Mac", "build-box-02", "gpu-runner"],
    show: "显示",
    showItems: ["工具调用", "思考过程", "Token 用量"],
    archive: "归档",
    delete: "删除会话",
    popover: {
      trigger: "分享",
      title: "分享此会话",
      description: "拿到链接的人都可以查看对话记录，但不能发送消息。",
      link: "https://penguin.ooo/s/k3x9q2",
      copy: "复制链接",
      allowReplies: "允许查看者派生副本",
    },
    tooltips: [
      { trigger: "归档", tip: "归档会话" },
      { trigger: "分支", tip: "在新分支上继续" },
      { trigger: "删除", tip: "删除（⌫）" },
    ],
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    label: `Refactor every settings form in packages/web to use the new Field component on ${LONG_MACHINE}`,
    rename: "R",
    duplicate: "Duplicate with all 1,234,567 messages and attachments",
    branch: "Continue on feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field",
    machines: [LONG_MACHINE, "M", "🐧 This Mac", "/Volumes/build/northwind/agent-runtime/runners/eu-central-1/spot/7f3a9c"],
    showItems: ["Tool calls (1,234,567)", "✓", "Token usage and cost estimate for Northwind Industries Holdings"],
    delete: `Delete session and notify ${EMAIL}`,
    popover: {
      trigger: "🔗 Share",
      title: `Share “Refactor every settings form” with Northwind Industries Holdings`,
      description: "",
      link: LINK,
      copy: "Copy",
      allowReplies: "Let viewers fork it, including the 1,234,567 people in Northwind Industries Holdings",
    },
    tooltips: [
      { trigger: "A", tip: `Archive session and keep its ${"1,234,567"} tool results` },
      { trigger: "Branch", tip: "feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field" },
      { trigger: "🗑️", tip: EMAIL },
    ],
  },
  zh: {
    ...normal.zh,
    label: `在 ${LONG_MACHINE} 上把 packages/web 里的所有设置表单改成新的 Field 组件`,
    rename: "改",
    duplicate: "连同全部 1,234,567 条消息和附件一起复制",
    branch: "在 feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field 分支上继续",
    machines: [LONG_MACHINE, "机", "🐧 这台 Mac", "/Volumes/build/northwind/agent-runtime/runners/eu-central-1/spot/7f3a9c"],
    showItems: ["工具调用（1,234,567）", "✓", "Northwind Industries Holdings 的 Token 用量与费用估算"],
    delete: `删除会话并通知 ${EMAIL}`,
    popover: {
      trigger: "🔗 分享",
      title: "把「重构所有设置表单」分享给 Northwind Industries Holdings",
      description: "",
      link: LINK,
      copy: "复制",
      allowReplies: "允许查看者派生副本，包括 Northwind Industries Holdings 的全部 1,234,567 位成员",
    },
    tooltips: [
      { trigger: "归", tip: "归档会话并保留它的 1,234,567 条工具结果" },
      { trigger: "分支", tip: "feature/ALEKSANDRA-1234567-refactor-every-settings-form-to-use-field" },
      { trigger: "🗑️", tip: EMAIL },
    ],
  },
}

export default function MenusStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="menus" meta={meta}>
      <Section id="menu" title={c.sections.menu} frame height={520}>
        <DropdownMenu open>
          <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label={c.actions} />}>
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64" align="start">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{c.label}</DropdownMenuLabel>
              <DropdownMenuItem>
                <PencilIcon />
                {c.rename}
                <DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem>
                <CopyIcon />
                {c.duplicate}
                <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled>
                <GitBranchIcon />
                {c.branch}
              </DropdownMenuItem>
              <DropdownMenuSub open>
                <DropdownMenuSubTrigger>{c.moveTo}</DropdownMenuSubTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup value={c.machines[1]}>
                      {c.machines.map((m) => (
                        <DropdownMenuRadioItem key={m} value={m}>
                          {m}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{c.show}</DropdownMenuLabel>
              {c.showItems.map((s, i) => (
                <DropdownMenuCheckboxItem key={i} checked={i !== 1}>
                  {s}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <ArchiveIcon />
                {c.archive}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive">
                <TrashIcon />
                {c.delete}
                <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Section>

      <Section id="popover" title={c.sections.popover} frame height={360}>
        <Popover open>
          <PopoverTrigger render={<Button variant="outline" />}>
            <ShareIcon />
            {c.popover.trigger}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <PopoverHeader>
              <PopoverTitle>{c.popover.title}</PopoverTitle>
              {c.popover.description ? <PopoverDescription>{c.popover.description}</PopoverDescription> : null}
            </PopoverHeader>
            <div className="flex flex-col gap-3">
              <div className="flex gap-2">
                <Input readOnly defaultValue={c.popover.link} aria-label={c.popover.title} />
                <Button size="sm" variant="outline" className="h-8">
                  <CopyIcon />
                  {c.popover.copy}
                </Button>
              </div>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="m-fork" className="font-normal">
                  {c.popover.allowReplies}
                </FieldLabel>
                <Switch id="m-fork" defaultChecked />
              </Field>
            </div>
          </PopoverContent>
        </Popover>
      </Section>

      {c.tooltips.map((t, i) => (
        <Section key={i} id={`tooltip-${i}`} title={`${c.sections.tooltip} ${i + 1}`} frame height={150} className="pt-14">
          <Tooltip open>
            <TooltipTrigger render={<Button variant="outline" size="sm" />}>{t.trigger}</TooltipTrigger>
            <TooltipContent side={i === 2 ? "right" : "top"}>{t.tip}</TooltipContent>
          </Tooltip>
        </Section>
      ))}
    </StressPage>
  )
}

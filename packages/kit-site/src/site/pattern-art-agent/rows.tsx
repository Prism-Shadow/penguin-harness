import * as React from "react"
import {
  ElapsedTime,
  StatusIcon,
  Tool,
  ToolContent,
  ToolHeader,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
  type ToolState,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../../blocks/demo-data"
import { useT } from "../pattern-art"

/**
 * The rows of agent work, drawn once for every pattern page: a row reads icon, name, target,
 * meta, as the product's does (DESIGN.md §Long content). The name is a word in the UI face, the
 * target (a path, a command) takes the free space and is cut in the middle, and the meta (line
 * counts, a result, the duration) ends the row in one column.
 */

type Words = [en: string, zh: string]

/** A settled duration in the page language: `0.4s`, `4m 12s`. */
export function Took({ ms }: { ms: number }) {
  return <ElapsedTime offset={ms} running={false} />
}

/**
 * One tool call. The meta is decided once for every picture: the call's own figure when it has
 * one (`note`: `+2 −1`, "1 failed"), otherwise how long it took (`ms`). `verbOnPhone={false}`
 * hides the name below `sm` on a row whose command would otherwise be cut (the name stays for a
 * screen reader).
 */
export function ToolRow({
  state = "output-available",
  verb,
  target,
  code = true,
  note,
  ms,
  verbOnPhone = true,
  column,
  open,
  action,
  children,
}: {
  state?: ToolState
  verb: Words
  target?: string
  code?: boolean
  note?: React.ReactNode
  ms?: number
  verbOnPhone?: boolean
  /** A row with nothing to open, in a list whose other rows open: keep its meta in their column
   *  (the width of the chevron and its gap). */
  column?: boolean
  open?: boolean
  /** A `ToolAction` beside the line. */
  action?: React.ReactNode
  /** The call's body: a `ToolOutput`, a log. */
  children?: React.ReactNode
}) {
  const t = useT()
  return (
    <Tool state={state} defaultOpen={open}>
      <ToolHeader>
        <ToolTitle className={verbOnPhone ? undefined : "max-sm:sr-only"}>{t(...verb)}</ToolTitle>
        {target ? <ToolTarget code={code}>{target}</ToolTarget> : null}
        {note != null || ms != null ? (
          <ToolMeta className={column && !children ? "me-6" : undefined}>{note ?? <Took ms={ms!} />}</ToolMeta>
        ) : null}
        {action}
      </ToolHeader>
      {children ? <ToolContent>{children}</ToolContent> : null}
    </Tool>
  )
}

const stat = (f: { added: number; removed: number }) => (f.removed ? `+${f.added} −${f.removed}` : `+${f.added}`)

/** An edit: the file and its line counts. Defaults to the story's first file, refresh.ts. */
export function EditedRow({
  file = tokenRefresh.files[0],
  column,
}: {
  file?: { path: string; added: number; removed: number }
  column?: boolean
}) {
  return <ToolRow verb={["Edited", "编辑了"]} target={file.path} note={stat(file)} column={column} />
}

/** One read. Its duration is made from the path, so a list of reads does not repeat one figure. */
export function ReadRow({ path, open, children }: { path: string; open?: boolean; children?: React.ReactNode }) {
  return (
    <ToolRow verb={["Read", "读取了"]} target={path} ms={40 + ((path.length * 37) % 90)} open={open}>
      {children}
    </ToolRow>
  )
}

/** The story's six reads as one row that opens to the files: the same drawing on every page. */
export function ReadGroupRow({ open = false }: { open?: boolean }) {
  const files = tokenRefresh.reads
  return (
    <ToolRow verb={[`Read ${files.length} files`, `读取了 ${files.length} 个文件`]} ms={520} open={open}>
      <Trace>
        {files.map((f) => (
          <TraceLine key={f}>
            <TraceTarget code>{f}</TraceTarget>
          </TraceLine>
        ))}
      </Trace>
    </ToolRow>
  )
}

/** The story's failing test run, its output under the kit's "Failed" label, open unless `open={false}`. */
export function FailedRunRow({
  open = true,
  summary = true,
  command = tokenRefresh.testCommand,
  failure = tokenRefresh.failure,
}: {
  open?: boolean
  summary?: boolean
  command?: string
  failure?: string
}) {
  const t = useT()
  return (
    <ToolRow
      state="output-error"
      verb={["Ran", "运行了"]}
      verbOnPhone={false}
      target={command}
      note={summary ? t("1 failed", "1 个失败") : t("Failed", "失败")}
      open={open}
    >
      <ToolOutput errorText={failure} />
    </ToolRow>
  )
}

/**
 * A line of the run that is not a tool call (the run stopped), in the rows' own box: the 16px
 * icon and the 8px gap of a Tool row, so its icon and text share their left edges.
 */
export function StatusRow({
  status,
  children,
}: {
  status: React.ComponentProps<typeof StatusIcon>["status"]
  children: React.ReactNode
}) {
  return (
    <TraceLine>
      <TraceIcon>
        <StatusIcon status={status} />
      </TraceIcon>
      <TraceTitle className="text-foreground whitespace-normal break-keep text-pretty">{children}</TraceTitle>
    </TraceLine>
  )
}

import { CircleCheckIcon, CircleXIcon, Loader2Icon } from "lucide-react"
import { Button, Tool, ToolAction, ToolHeader, ToolTarget, ToolTitle, Trace } from "@prismshadow/penguin-kit"

import { e2eRun, tokenRefresh } from "../../blocks/demo-data"
import { Line, Pin } from "../pattern-art"
import { C, Pane, useT } from "./common"
import { EditedRow, FailedRunRow, ReadGroupRow, ReadRow, ToolRow } from "./rows"

/* Tool calls: one line per call, in the person's words; details a click away; errors open. */

// demo-data's token-refresh run: its reads (rows.tsx draws them, the edit and the failing test).
const { reads } = tokenRefresh

function Slow() {
  const t = useT()
  return (
    <ToolRow
      state="input-available"
      verb={["Running", "正在运行"]}
      verbOnPhone={false}
      target={e2eRun.command}
      ms={252_000}
      action={
        <ToolAction>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Cancel", "取消")}
          </Button>
        </ToolAction>
      }
    />
  )
}

export function ToolCallsHero() {
  return (
    <div className="flex w-full max-w-md flex-col pl-8 text-sm sm:pl-0">
      <Trace className="relative">
        <div className="relative">
          <ReadGroupRow />
          <Pin n={1} className="top-0 -left-8" />
        </div>
        <div className="relative">
          <EditedRow column />
          <Pin n={2} className="top-0 -left-8" />
        </div>
        <div className="relative">
          <FailedRunRow />
          <Pin n={3} className="top-0 -left-8" />
        </div>
        <div className="relative">
          <Slow />
          <Pin n={4} className="top-0.5 -left-8" />
        </div>
      </Trace>
    </div>
  )
}

export const toolCallsArt = {
  "tools-title-words": () => (
    <Pane className="p-3">
      <Trace>
        <ReadRow path="src/auth/refresh.ts" />
        <EditedRow />
      </Trace>
    </Pane>
  ),
  "tools-title-raw": () => (
    <Pane className="p-3">
      <Trace>
        {["read_file", "edit_file"].map((name) => (
          <Tool key={name} state="output-available">
            <ToolHeader>
              <ToolTitle>
                <C>{name}</C>
              </ToolTitle>
              <ToolTarget code position="end">{`{"path":"src/auth/refresh.ts"}`}</ToolTarget>
            </ToolHeader>
          </Tool>
        ))}
      </Trace>
    </Pane>
  ),
  "tools-reads-grouped": () => (
    <Pane className="p-3">
      <Trace>
        <ReadGroupRow />
        <EditedRow column />
      </Trace>
    </Pane>
  ),
  "tools-reads-each": () => (
    <Pane className="p-3">
      <Trace>
        {reads.map((r) => (
          <ReadRow key={r} path={r} />
        ))}
        <EditedRow />
      </Trace>
    </Pane>
  ),
}

export function ToolCallsThumb() {
  const rows = [CircleCheckIcon, CircleCheckIcon, CircleXIcon, Loader2Icon]
  return (
    <div className="bg-card ring-foreground/10 flex w-44 flex-col gap-2 rounded-lg p-2.5 ring-1">
      {rows.map((Icon, i) => (
        <span key={i} className="flex items-center gap-1.5">
          <Icon aria-hidden="true" className={i === 2 ? "text-destructive size-3" : "text-muted-foreground size-3"} />
          <Line className={i % 2 ? "w-1/2" : "w-3/4"} />
        </span>
      ))}
    </div>
  )
}

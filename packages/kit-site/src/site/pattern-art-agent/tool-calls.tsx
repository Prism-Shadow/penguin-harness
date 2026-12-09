import { CircleCheckIcon, CircleXIcon, Loader2Icon } from "lucide-react"
import {
  Button,
  ElapsedTime,
  Tool,
  ToolAction,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolOutput,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

import { Line, Pin } from "../pattern-art"
import { C, Pane, useT } from "./common"

/* Tool calls: one line per call, in the person's words; details a click away; errors open. */

const reads = [
  "src/auth/refresh.ts",
  "src/auth/session.ts",
  "src/auth/token.ts",
  "src/auth/refresh.test.ts",
  "src/api/client.ts",
  "src/api/retry.ts",
]

const failure = "FAIL src/auth/refresh.test.ts\n  ✕ refreshes 30 s before expiry\n    Expected 1 call, received 0"

function Done({ verb, path, note }: { verb: [string, string]; path: string; note?: string }) {
  const t = useT()
  return (
    <Tool state="output-available">
      <ToolHeader>
        <ToolTitle>
          {t(...verb)} <C>{path}</C>
        </ToolTitle>
        {note ? <ToolDescription>{note}</ToolDescription> : null}
      </ToolHeader>
    </Tool>
  )
}

function ReadGroup() {
  const t = useT()
  return (
    <Tool state="output-available">
      <ToolHeader>
        <ToolTitle>{t("Read 6 files", "读取了 6 个文件")}</ToolTitle>
      </ToolHeader>
    </Tool>
  )
}

function Failed({
  open = true,
  summary = true,
  cmd = "npm test -- src/auth",
}: {
  open?: boolean
  summary?: boolean
  cmd?: string
}) {
  const t = useT()
  return (
    <Tool state="output-error" defaultOpen={open}>
      <ToolHeader>
        <ToolTitle>
          {t("Ran", "运行了")} <C>{cmd}</C>
        </ToolTitle>
        {summary ? <ToolDescription>{t("1 test failed", "1 个测试失败")}</ToolDescription> : null}
      </ToolHeader>
      <ToolContent>
        <ToolOutput errorText={failure} />
      </ToolContent>
    </Tool>
  )
}

function Slow({ cancel = true }: { cancel?: boolean }) {
  const t = useT()
  return (
    <Tool state="input-available">
      <ToolHeader>
        <ToolTitle>
          {t("Running", "正在运行")} <C>npm run e2e</C>
        </ToolTitle>
        <ToolDescription>
          <ElapsedTime offset={252_000} running={false} />
        </ToolDescription>
        {cancel ? (
          <ToolAction>
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Cancel", "取消")}
            </Button>
          </ToolAction>
        ) : null}
      </ToolHeader>
    </Tool>
  )
}

export function ToolCallsHero() {
  return (
    <div className="flex w-full max-w-md flex-col pl-8 text-sm sm:pl-0">
      <Trace className="relative gap-1">
        <div className="relative">
          <ReadGroup />
          <Pin n={1} className="top-0.5 -left-8" />
        </div>
        <div className="relative">
          <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
          <Pin n={2} className="top-0.5 -left-8" />
        </div>
        <div className="relative">
          <Failed />
          <Pin n={3} className="top-0.5 -left-8" />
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
        <Done verb={["Read", "读取了"]} path="src/auth/refresh.ts" />
        <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
      </Trace>
    </Pane>
  ),
  "tools-title-raw": () => (
    <Pane className="p-3">
      <Trace>
        {["read_file", "edit_file"].map((name) => (
          <Tool key={name} state="output-available">
            <ToolHeader>
              <ToolTitle className="shrink-0">
                <C>{name}</C>
              </ToolTitle>
              <ToolDescription className="min-w-0 truncate">
                <C>{`{"path":"src/auth/refresh.ts"}`}</C>
              </ToolDescription>
            </ToolHeader>
          </Tool>
        ))}
      </Trace>
    </Pane>
  ),
  "tools-error-open": () => (
    <Pane className="p-3">
      <Trace>
        <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
        <Failed cmd="npm test" />
      </Trace>
    </Pane>
  ),
  "tools-error-closed": () => (
    <Pane className="p-3">
      <Trace>
        <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
        <Failed cmd="npm test" open={false} summary={false} />
      </Trace>
    </Pane>
  ),
  "tools-reads-grouped": () => (
    <Pane className="p-3">
      <Trace>
        <ReadGroup />
        <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
      </Trace>
    </Pane>
  ),
  "tools-reads-each": () => (
    <Pane className="p-3">
      <Trace>
        {reads.map((r) => (
          <Done key={r} verb={["Read", "读取了"]} path={r} />
        ))}
        <Done verb={["Edited", "编辑了"]} path="src/auth/refresh.ts" note="+2 −1" />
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

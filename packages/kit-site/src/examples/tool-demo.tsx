import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

import { migrateRun } from "../blocks/demo-data"

// The Field migration's tool calls on build-box-02; the times are toolTimes', written out for the Chinese.
export function ToolDemo() {
  return (
    <Trace className="max-w-md">
      <Tool state="output-available" defaultOpen>
        <ToolHeader>
          <ToolTitle>Ran</ToolTitle>
          <ToolTarget code>git status --short</ToolTarget>
          <ToolMeta>0.4s</ToolMeta>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "git status --short" }} />
          <ToolOutput output={" M packages/kit/src/components/field.tsx\n M packages/web/src/settings/page.tsx\n?? packages/kit/test/field.test.tsx"} />
        </ToolContent>
      </Tool>
      <Tool state="input-available">
        <ToolHeader>
          <ToolTitle>Running</ToolTitle>
          <ToolTarget code>pnpm test</ToolTarget>
          <ToolMeta>12s</ToolMeta>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "pnpm test" }} />
        </ToolContent>
      </Tool>
      <Tool state="output-error">
        <ToolHeader>
          <ToolTitle>Failed to read</ToolTitle>
          <ToolTarget code>{migrateRun.misreadPath}</ToolTarget>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ path: migrateRun.misreadPath }} />
          <ToolOutput errorText={`ENOENT: no such file or directory, open '${migrateRun.misreadPath}'`} />
        </ToolContent>
      </Tool>
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle>Denied</ToolTitle>
          <ToolTarget code>{migrateRun.denied}</ToolTarget>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: migrateRun.denied }} />
        </ToolContent>
      </Tool>
    </Trace>
  )
}

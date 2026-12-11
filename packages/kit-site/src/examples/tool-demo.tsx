import {
  Tool,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolInput,
  ToolOutput,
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
          <ToolTitle>Ran <code className="font-mono">git status --short</code></ToolTitle>
          <ToolDescription>0.4s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "git status --short" }} />
          <ToolOutput output={" M packages/kit/src/components/field.tsx\n M packages/web/src/settings/page.tsx\n?? packages/kit/test/field.test.tsx"} />
        </ToolContent>
      </Tool>
      <Tool state="input-available">
        <ToolHeader>
          <ToolTitle>Running <code className="font-mono">pnpm test</code></ToolTitle>
          <ToolDescription>12s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "pnpm test" }} />
        </ToolContent>
      </Tool>
      <Tool state="output-error">
        <ToolHeader>
          <ToolTitle>Failed to read <code className="font-mono">{migrateRun.misreadPath}</code></ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ path: migrateRun.misreadPath }} />
          <ToolOutput errorText={`ENOENT: no such file or directory, open '${migrateRun.misreadPath}'`} />
        </ToolContent>
      </Tool>
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle>Denied <code className="font-mono">{migrateRun.denied}</code></ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: migrateRun.denied }} />
        </ToolContent>
      </Tool>
    </Trace>
  )
}

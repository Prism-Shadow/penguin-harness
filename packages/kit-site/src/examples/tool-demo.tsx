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

export function ToolDemo() {
  return (
    <Trace className="max-w-md">
      <Tool state="output-available" defaultOpen>
        <ToolHeader>
          <ToolTitle>Ran git status --short</ToolTitle>
          <ToolDescription>0.4s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "git status --short", cwd: "~/Developer/acme" }} />
          <ToolOutput output={" M app/api/chat/route.ts\n M components/chat.tsx\n?? components/tool.tsx"} />
        </ToolContent>
      </Tool>
      <Tool state="input-available">
        <ToolHeader>
          <ToolTitle>Running pnpm test</ToolTitle>
          <ToolDescription>12s</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "pnpm test" }} />
        </ToolContent>
      </Tool>
      <Tool state="output-error">
        <ToolHeader>
          <ToolTitle>Read app/settings/page.tsx</ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ path: "app/settings/page.tsx" }} />
          <ToolOutput errorText="ENOENT: no such file or directory, open 'app/settings/page.tsx'" />
        </ToolContent>
      </Tool>
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle>Run rm -rf node_modules</ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "rm -rf node_modules" }} />
        </ToolContent>
      </Tool>
    </Trace>
  )
}

import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput, ToolTitle } from "@prismshadow/penguin-kit"

export function PatternHowToHappyPath() {
  return (
    <Tool state="output-available" defaultOpen className="w-full max-w-md">
      <ToolHeader>
        <ToolTitle>Ran pnpm test</ToolTitle>
      </ToolHeader>
      <ToolContent>
        <ToolInput input={{ command: "pnpm test" }} />
        <ToolOutput output="42 passed in 3.1s" />
      </ToolContent>
    </Tool>
  )
}

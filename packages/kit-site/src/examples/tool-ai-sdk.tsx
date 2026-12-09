import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@prismshadow/penguin-kit"

const part = {
  type: "tool-web_search",
  toolCallId: "call_1",
  state: "output-available",
  input: { query: "emperor penguin diving depth" },
} as const

export function ToolAiSdk() {
  return (
    <Tool defaultOpen className="max-w-md">
      <ToolHeader type={part.type} state={part.state} />
      <ToolContent>
        <ToolInput input={part.input} />
        <ToolOutput
          output={
            <ul className="list-disc ps-5 text-sm">
              <li>Emperor penguins dive to about 500 m.</li>
              <li>The deepest recorded dive is 564 m.</li>
            </ul>
          }
        />
      </ToolContent>
    </Tool>
  )
}

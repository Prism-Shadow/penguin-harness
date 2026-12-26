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
  input: { query: "PenguinHarness connect a remote machine over SSH" },
} as const

export function ToolAiSdk() {
  return (
    <Tool defaultOpen className="max-w-md">
      <ToolHeader type={part.type} state={part.state} input={part.input} />
      <ToolContent>
        <ToolInput input={part.input} />
        <ToolOutput
          output={
            <ul className="list-disc ps-5 text-sm">
              <li>Add the machine’s address under Settings › Machines.</li>
              <li>A session can’t start on a machine that is offline.</li>
            </ul>
          }
        />
      </ToolContent>
    </Tool>
  )
}

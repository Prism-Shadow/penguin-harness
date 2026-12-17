import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@prismshadow/penguin-kit"

import { instructionsMaxChars, outputTokens, weeklyBudget } from "../blocks/demo-data"

export default function InputGroupTextExample() {
  return (
    <div className="grid w-full max-w-sm gap-6">
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>$</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput placeholder={weeklyBudget.limit.toFixed(2)} />
        <InputGroupAddon align="inline-end">
          <InputGroupText>per week</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>https://</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput placeholder="mcp.example.com" className="pl-0.5!" />
        <InputGroupAddon align="inline-end">
          <InputGroupText>/sse</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput placeholder={outputTokens.default.toLocaleString("en-US")} />
        <InputGroupAddon align="inline-end">
          <InputGroupText>tokens</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupTextarea placeholder="Instructions for this Project" />
        <InputGroupAddon align="block-end">
          <InputGroupText className="text-xs text-muted-foreground">
            {`${instructionsMaxChars.toLocaleString("en-US")} characters left`}
          </InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

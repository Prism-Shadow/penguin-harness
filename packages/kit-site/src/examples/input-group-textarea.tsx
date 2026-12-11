import {
  CopyIcon,
  CornerDownLeftIcon,
  FileTerminalIcon,
  RefreshCwIcon,
} from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@prismshadow/penguin-kit"

export default function InputGroupTextareaExample() {
  return (
    <div className="grid w-full max-w-md gap-4">
      <InputGroup>
        <InputGroupTextarea
          id="textarea-setup-script"
          aria-label="Setup script"
          placeholder="pnpm install && pnpm test"
          className="min-h-[200px] font-mono"
        />
        <InputGroupAddon align="block-end" className="border-t">
          <InputGroupText>Line 1, column 1</InputGroupText>
          <InputGroupButton size="sm" className="ml-auto" variant="default">
            Run <CornerDownLeftIcon />
          </InputGroupButton>
        </InputGroupAddon>
        <InputGroupAddon align="block-start" className="border-b">
          <InputGroupText className="font-mono font-medium">
            <FileTerminalIcon />
            setup.sh
          </InputGroupText>
          <InputGroupButton
            className="ml-auto"
            size="icon-xs"
            aria-label="Reset script"
          >
            <RefreshCwIcon />
          </InputGroupButton>
          <InputGroupButton variant="ghost" size="icon-xs" aria-label="Copy script">
            <CopyIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

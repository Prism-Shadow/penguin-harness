import { BotIcon, ChevronDownIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { ButtonGroup } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export default function ButtonGroupPopover() {
  return (
    <ButtonGroup>
      <Button variant="outline">
        <BotIcon /> New session
      </Button>
      <Popover>
        <PopoverTrigger
          render={
            <Button variant="outline" size="icon" aria-label="Start with a task" />
          }
        >
          <ChevronDownIcon />
        </PopoverTrigger>
        <PopoverContent align="end" className="rounded-xl text-sm">
          <PopoverHeader>
            <PopoverTitle>Start a session with a task</PopoverTitle>
            <PopoverDescription>
              The agent starts on it right away.
            </PopoverDescription>
          </PopoverHeader>
          <Field>
            <FieldLabel htmlFor="task" className="sr-only">
              Task description
            </FieldLabel>
            <Textarea
              id="task"
              placeholder="Fix the flaky upload test…"
              className="resize-none"
            />
            <FieldDescription>
              Runs on build-box-01 with Claude Sonnet 5.5.
            </FieldDescription>
          </Field>
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  )
}

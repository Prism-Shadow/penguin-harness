import { BotIcon, ChevronDownIcon } from "lucide-react"

import {
  Button,
  ButtonGroup,
  Field,
  FieldDescription,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Textarea,
} from "@prismshadow/penguin-kit"

import { sessionModels } from "../blocks/demo-data"

export default function ButtonGroupPopover() {
  return (
    <ButtonGroup>
      <Button variant="outline">
        <BotIcon /> New chat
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
              {`Runs on this machine with ${sessionModels[0].name}.`}
            </FieldDescription>
          </Field>
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  )
}

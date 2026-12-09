import { FolderIcon } from "lucide-react"

import {
  Field,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@prismshadow/penguin-kit"

export function InputGroupInlineStart() {
  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="inline-start-input">Workspace path</FieldLabel>
      <InputGroup>
        <InputGroupInput id="inline-start-input" placeholder="~/code/billing-api"
          className="font-mono"
        />
        <InputGroupAddon align="inline-start">
          <FolderIcon className="text-muted-foreground" />
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}

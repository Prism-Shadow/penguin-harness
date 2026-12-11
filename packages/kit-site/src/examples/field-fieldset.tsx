import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { newMachine } from "../blocks/demo-data"

export function FieldFieldset() {
  return (
    <FieldSet className="w-full max-w-sm">
      <FieldLegend>SSH connection</FieldLegend>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="ssh-host">Host</FieldLabel>
          <Input id="ssh-host" type="text" placeholder={newMachine.address} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="ssh-user">User</FieldLabel>
            <Input id="ssh-user" type="text" placeholder={newMachine.user} />
          </Field>
          <Field>
            <FieldLabel htmlFor="ssh-port">Port</FieldLabel>
            <Input id="ssh-port" type="text" inputMode="numeric" placeholder={String(newMachine.port)} />
          </Field>
        </div>
      </FieldGroup>
    </FieldSet>
  )
}

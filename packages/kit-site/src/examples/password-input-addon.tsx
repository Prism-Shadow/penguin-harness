import { KeyRoundIcon } from "lucide-react"

import { Field, FieldLabel, InputGroupAddon, PasswordInput } from "@prismshadow/penguin-kit"

export default function PasswordInputAddon() {
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="password-api-key">API key</FieldLabel>
      <PasswordInput id="password-api-key" autoComplete="off" defaultValue="pk-demo-4f9a1c7e2b">
        <InputGroupAddon>
          <KeyRoundIcon />
        </InputGroupAddon>
      </PasswordInput>
    </Field>
  )
}

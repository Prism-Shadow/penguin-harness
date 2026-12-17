import { KeyRoundIcon } from "lucide-react"

import { Field, FieldLabel, InputGroupAddon, PasswordInput } from "@prismshadow/penguin-kit"

import { demoApiKey } from "../blocks/demo-data"

export default function PasswordInputAddon() {
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="password-api-key">API key</FieldLabel>
      <PasswordInput id="password-api-key" autoComplete="off" defaultValue={demoApiKey}>
        <InputGroupAddon>
          <KeyRoundIcon />
        </InputGroupAddon>
      </PasswordInput>
    </Field>
  )
}

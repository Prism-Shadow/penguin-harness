import { Field, FieldLabel, Input } from "@prismshadow/penguin-kit"

export default function InfoPopoverField() {
  return (
    <Field className="w-full max-w-xs">
      <FieldLabel htmlFor="vault-path" info="Where agents read secrets from. Changing it moves no secrets.">
        Vault
      </FieldLabel>
      <Input id="vault-path" defaultValue="~/.penguin/vault" />
    </Field>
  )
}

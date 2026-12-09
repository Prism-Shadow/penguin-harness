import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

export function InputDemo() {
  return (
    <Field>
      <FieldLabel htmlFor="input-demo-api-key">API key</FieldLabel>
      <Input id="input-demo-api-key" type="password" placeholder="sk-..." />
      {/* copy-ignore-next-line 36: a consequence (where the key goes), not the label again */}
      <FieldDescription>
        Your API key is encrypted and stored securely.
      </FieldDescription>
    </Field>
  )
}

import { Field, FieldLabel, NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@prismshadow/penguin-kit"

export default function NativeSelectGroups() {
  return (
    <Field className="w-56">
      <FieldLabel htmlFor="native-select-model">Model</FieldLabel>
      <NativeSelect id="native-select-model" defaultValue="claude-sonnet-5-5">
        <NativeSelectOptGroup label="Anthropic">
          <NativeSelectOption value="claude-opus-5-5">Claude Opus 5.5</NativeSelectOption>
          <NativeSelectOption value="claude-sonnet-5-5">Claude Sonnet 5.5</NativeSelectOption>
        </NativeSelectOptGroup>
        <NativeSelectOptGroup label="OpenAI">
          <NativeSelectOption value="gpt-5">GPT-5</NativeSelectOption>
          <NativeSelectOption value="gpt-5-mini">GPT-5 mini</NativeSelectOption>
        </NativeSelectOptGroup>
      </NativeSelect>
    </Field>
  )
}

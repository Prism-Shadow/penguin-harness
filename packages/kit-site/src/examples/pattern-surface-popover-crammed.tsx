import {
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from "@prismshadow/penguin-kit"

export function PatternSurfacePopoverCrammed() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>Edit provider</PopoverTrigger>
      <PopoverContent className="w-72">
        <FieldGroup className="gap-3">
          <Field>
            <FieldLabel htmlFor="surface-crammed-url">Base URL</FieldLabel>
            <Input id="surface-crammed-url" defaultValue="https://openrouter.ai/api/v1" />
          </Field>
          <Field>
            <FieldLabel htmlFor="surface-crammed-model">Default model</FieldLabel>
            <NativeSelect id="surface-crammed-model" defaultValue="sonnet">
              <NativeSelectOption value="sonnet">claude-sonnet-4.5</NativeSelectOption>
              <NativeSelectOption value="gpt">gpt-5</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="surface-crammed-timeout">Request timeout (seconds)</FieldLabel>
            <Input id="surface-crammed-timeout" type="number" defaultValue={120} />
          </Field>
          <Field orientation="horizontal">
            <Switch id="surface-crammed-stream" defaultChecked />
            <FieldLabel htmlFor="surface-crammed-stream">Stream responses</FieldLabel>
          </Field>
          <Button size="sm">Save</Button>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

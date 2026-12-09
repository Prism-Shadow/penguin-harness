import {
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Switch,
} from "@prismshadow/penguin-kit"

export function PatternSurfaceSheetProvider() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" />}>Edit provider</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>OpenRouter</SheetTitle>
          <SheetDescription>Used by 3 sessions. Changes apply to their next request.</SheetDescription>
        </SheetHeader>
        <FieldGroup className="flex-1 overflow-y-auto px-4">
          <Field>
            <FieldLabel htmlFor="surface-provider-url">Base URL</FieldLabel>
            <Input id="surface-provider-url" defaultValue="https://openrouter.ai/api/v1" />
          </Field>
          <Field>
            <FieldLabel htmlFor="surface-provider-model">Default model</FieldLabel>
            <NativeSelect id="surface-provider-model" defaultValue="sonnet">
              <NativeSelectOption value="sonnet">claude-sonnet-4.5</NativeSelectOption>
              <NativeSelectOption value="gpt">gpt-5</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="surface-provider-timeout">Request timeout (seconds)</FieldLabel>
            <Input id="surface-provider-timeout" type="number" defaultValue={120} />
            <FieldDescription>A request that takes longer is retried once.</FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Switch id="surface-provider-stream" defaultChecked />
            <FieldLabel htmlFor="surface-provider-stream">Stream responses</FieldLabel>
          </Field>
        </FieldGroup>
        <SheetFooter>
          <SheetClose render={<Button />}>Save</SheetClose>
          <SheetClose render={<Button variant="outline" />}>Cancel</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

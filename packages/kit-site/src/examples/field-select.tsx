import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const items = [
  { label: "Claude Sonnet 5.5", value: "claude-sonnet-5-5" },
  { label: "Claude Opus 5.5", value: "claude-opus-5-5" },
  { label: "GPT-5", value: "gpt-5" },
  { label: "GPT-5 mini", value: "gpt-5-mini" },
]

export default function FieldSelect() {
  return (
    <Field className="w-full max-w-xs">
      <FieldLabel htmlFor="field-select-model">Default model</FieldLabel>
      <Select items={items} defaultValue="claude-sonnet-5-5">
        <SelectTrigger id="field-select-model">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items
              .filter((item) => item.value !== null)
              .map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <FieldDescription>For new sessions; each one can switch.</FieldDescription>
    </Field>
  )
}

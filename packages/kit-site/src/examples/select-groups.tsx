import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

export function SelectGroups() {
  const anthropic = [
    { label: "Claude Opus 5.5", value: "opus" },
    { label: "Claude Sonnet 5.5", value: "sonnet" },
    { label: "Claude Haiku 5.5", value: "haiku" },
  ]
  const openai = [
    { label: "GPT-5", value: "gpt" },
    { label: "GPT-5 mini", value: "gpt-mini" },
  ]
  const allItems = [
    { label: "Choose a model", value: null },
    ...anthropic,
    ...openai,
  ]
  return (
    <Select items={allItems}>
      <SelectTrigger className="w-full max-w-48" aria-label="Model">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Anthropic</SelectLabel>
          {anthropic.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>OpenAI</SelectLabel>
          {openai.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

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

import { models } from "../blocks/demo-data"

export function SelectGroups() {
  const anthropic = [models.opus, models.sonnet, models.haiku].map((m) => ({ label: m.name, value: m.id }))
  const openai = [models.gpt, models.gptMini].map((m) => ({ label: m.name, value: m.id }))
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
          <SelectLabel>{models.opus.provider}</SelectLabel>
          {anthropic.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>{models.gpt.provider}</SelectLabel>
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

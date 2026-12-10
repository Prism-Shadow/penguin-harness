import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

export function SelectDisabled() {
  const items = [
    { label: "Choose a machine", value: null },
    { label: "This Mac", value: "local" },
    { label: "build-box-02", value: "build-box-02" },
    { label: "gpu-runner", value: "gpu-runner", disabled: true },
  ]
  return (
    <Select items={items} disabled>
      <SelectTrigger className="w-full max-w-48" aria-label="Machine">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items
            .filter((item) => item.value !== null)
            .map((item) => (
              <SelectItem
                key={item.value}
                value={item.value}
                disabled={item.disabled}
              >
                {item.label}
              </SelectItem>
            ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

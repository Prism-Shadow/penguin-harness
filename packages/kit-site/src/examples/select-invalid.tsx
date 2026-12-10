import { Field, FieldError, FieldLabel } from "@prismshadow/penguin-kit"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const items = [
  { label: "Choose a machine", value: null },
  { label: "This Mac", value: "local" },
  { label: "build-box-02", value: "build-box-02" },
  { label: "gpu-runner", value: "gpu-runner" },
]

export function SelectInvalid() {
  return (
    <Field data-invalid className="w-full max-w-48">
      <FieldLabel htmlFor="select-invalid-machine">Machine</FieldLabel>
      <Select items={items}>
        <SelectTrigger id="select-invalid-machine" aria-invalid>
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
      <FieldError>Choose a machine to run the session on.</FieldError>
    </Field>
  )
}

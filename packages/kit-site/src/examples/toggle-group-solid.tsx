import {
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

const DAYS = [
  { value: "mon", short: "M", name: "Monday" },
  { value: "tue", short: "T", name: "Tuesday" },
  { value: "wed", short: "W", name: "Wednesday" },
  { value: "thu", short: "T", name: "Thursday" },
  { value: "fri", short: "F", name: "Friday" },
  { value: "sat", short: "S", name: "Saturday" },
  { value: "sun", short: "S", name: "Sunday" },
]

export function ToggleGroupSolid() {
  return (
    <ToggleGroup
      multiple
      variant="solid"
      spacing={1}
      defaultValue={["mon", "tue", "thu", "fri"]}
      aria-label="Days"
    >
      {DAYS.map((day) => (
        <ToggleGroupItem key={day.value} value={day.value} aria-label={day.name}>
          {day.short}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

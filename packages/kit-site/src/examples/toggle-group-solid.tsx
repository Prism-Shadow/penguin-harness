import {
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

const DAYS = [
  { value: "mon", label: "Mon" },
  { value: "tue", label: "Tue" },
  { value: "wed", label: "Wed" },
  { value: "thu", label: "Thu" },
  { value: "fri", label: "Fri" },
  { value: "sat", label: "Sat" },
  { value: "sun", label: "Sun" },
]

export function ToggleGroupSolid() {
  return (
    <ToggleGroup
      multiple
      variant="solid"
      spacing={1}
      className="flex-wrap justify-center"
      defaultValue={["mon", "tue", "thu", "fri"]}
      aria-label="Days of the week"
    >
      {DAYS.map((day) => (
        <ToggleGroupItem key={day.value} value={day.value}>
          {day.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

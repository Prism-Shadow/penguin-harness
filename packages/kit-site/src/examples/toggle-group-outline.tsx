import {
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

export function ToggleGroupOutline() {
  return (
    <ToggleGroup variant="outline" defaultValue={["all"]}>
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      <ToggleGroupItem value="waiting">Waiting</ToggleGroupItem>
    </ToggleGroup>
  )
}

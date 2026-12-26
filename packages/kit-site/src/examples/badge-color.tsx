import { Badge } from "@prismshadow/penguin-kit"

export function BadgeColor() {
  return (
    <div className="flex flex-wrap gap-2">
      <Badge color="blue">Invoices</Badge>
      <Badge color="teal">Travel</Badge>
      <Badge color="violet">Design</Badge>
      <Badge color="pink">Events</Badge>
      <Badge color="orange">Kitchen</Badge>
      <Badge color="olive">Garden</Badge>
      <Badge color="green">Sports</Badge>
    </div>
  )
}

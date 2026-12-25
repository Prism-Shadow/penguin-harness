import { Calendar, Card } from "@prismshadow/penguin-kit"

export function CalendarMultiple() {
  return (
    <Card flush className="mx-auto w-fit">
      <Calendar mode="multiple" />
    </Card>
  )
}

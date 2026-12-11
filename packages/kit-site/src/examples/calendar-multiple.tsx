import { Calendar } from "@prismshadow/penguin-kit"
import { Card, CardContent } from "@prismshadow/penguin-kit"

export function CalendarMultiple() {
  return (
    <Card className="mx-auto w-fit p-0">
      <CardContent className="p-0">
        <Calendar mode="multiple" />
      </CardContent>
    </Card>
  )
}

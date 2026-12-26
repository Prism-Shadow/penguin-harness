import { CalendarDaysIcon, FileTextIcon } from "lucide-react"

import {
  EntityCard,
  EntityCardContent,
  EntityCardDescription,
  EntityCardMedia,
  EntityCardTitle,
} from "@prismshadow/penguin-kit"

export function EntityCardColor() {
  return (
    <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
      <EntityCard>
        <EntityCardMedia color="blue">
          <FileTextIcon />
        </EntityCardMedia>
        <EntityCardContent>
          <EntityCardTitle render={<button type="button" />}>Quarterly report</EntityCardTitle>
          <EntityCardDescription>A document with three charts.</EntityCardDescription>
        </EntityCardContent>
      </EntityCard>
      <EntityCard>
        <EntityCardMedia color="teal">
          <CalendarDaysIcon />
        </EntityCardMedia>
        <EntityCardContent>
          <EntityCardTitle render={<button type="button" />}>Spring meetup</EntityCardTitle>
          <EntityCardDescription>A calendar for the whole team.</EntityCardDescription>
        </EntityCardContent>
      </EntityCard>
    </div>
  )
}

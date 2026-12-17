import {
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardMedia,
  EntityCardTitle,
} from "@prismshadow/penguin-kit"

import { iceShelfTheme } from "../blocks/demo-data"

export function EntityCardVertical() {
  return (
    <EntityCard orientation="vertical" className="w-full max-w-64">
      <EntityCardMedia variant="image">
        <img src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`} alt="" />
      </EntityCardMedia>
      <EntityCardContent>
        <EntityCardTitle render={<a href="#ice-shelf" />}>{`${iceShelfTheme} theme`}</EntityCardTitle>
        <EntityCardDescription>A cold, quiet theme with one warm accent.</EntityCardDescription>
      </EntityCardContent>
      <EntityCardActions>
        <Button size="sm" className="w-full">
          Apply theme
        </Button>
      </EntityCardActions>
    </EntityCard>
  )
}

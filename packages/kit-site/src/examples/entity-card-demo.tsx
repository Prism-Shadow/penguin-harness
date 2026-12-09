import { ChartColumnIcon } from "lucide-react"

import {
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
  MetaLine,
  MetaLineItem,
  Status,
} from "@prismshadow/penguin-kit"

export function EntityCardDemo() {
  return (
    <EntityCard className="w-full max-w-md">
      <EntityCardMedia>
        <ChartColumnIcon />
      </EntityCardMedia>
      <EntityCardContent>
        <EntityCardTitle render={<a href="#charts" />}>Charts</EntityCardTitle>
        {/* copy-ignore-next-line 36: the plugin's own one-line summary, not a definition of "Charts" */}
        <EntityCardDescription>Draws bar, line and pie charts from data in the conversation.</EntityCardDescription>
        <EntityCardFooter>
          <MetaLine>
            <MetaLineItem>v2.4.1</MetaLineItem>
            <MetaLineItem>
              <Status status="success">Installed</Status>
            </MetaLineItem>
            <MetaLineItem>Used by 3 agents</MetaLineItem>
          </MetaLine>
        </EntityCardFooter>
      </EntityCardContent>
      <EntityCardActions>
        <Button variant="outline" size="sm">
          Configure
        </Button>
      </EntityCardActions>
    </EntityCard>
  )
}

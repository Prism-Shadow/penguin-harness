import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit"

/** A drag under way: the lifted card dims, a line marks where it would land, a ring what it would go into. */
export function DestinationGridDrag() {
  return (
    <DestinationGrid aria-label="Apps" className="w-full max-w-2xl">
      <DestinationItem data-lifted="">
        <DestinationCard>
          <DestinationCardTitle>Terminal</DestinationCardTitle>
          <DestinationCardIcon>
            <AppIcon app="terminal" size={40} />
          </DestinationCardIcon>
        </DestinationCard>
      </DestinationItem>
      <DestinationItem data-drop="after">
        <DestinationCard>
          <DestinationCardTitle>Models</DestinationCardTitle>
          <DestinationCardIcon>
            <AppIcon app="models" size={40} />
          </DestinationCardIcon>
        </DestinationCard>
      </DestinationItem>
      <DestinationItem data-drop="into">
        <DestinationCard>
          <DestinationCardTitle>Plugins</DestinationCardTitle>
          <DestinationCardIcon>
            <AppIcon app="plugins" size={40} />
          </DestinationCardIcon>
        </DestinationCard>
      </DestinationItem>
    </DestinationGrid>
  )
}

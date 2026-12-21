import {
  AppIcon,
  DestinationCard,
  DestinationCardBadge,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit"

const places = [
  { app: "models", title: "Models" },
  { app: "plugins", title: "Plugins", update: true },
  { app: "machines", title: "Machines" },
  { app: "usage", title: "Cost Center" },
  { app: "terminal", title: "Terminal" },
  { app: "use-bento-slides/slides", title: "AI Slides" },
]

export function DestinationGridDemo() {
  return (
    <DestinationGrid aria-label="Apps" className="w-full max-w-2xl">
      {places.map((place) => (
        <DestinationItem key={place.app}>
          <DestinationCard aria-label={place.update ? `${place.title}, update available` : undefined}>
            <DestinationCardTitle>{place.title}</DestinationCardTitle>
            <DestinationCardIcon>
              <AppIcon app={place.app} size={40} />
            </DestinationCardIcon>
            {place.update && (
              <DestinationCardBadge>
                <span className="bg-info size-2 rounded-full" />
              </DestinationCardBadge>
            )}
          </DestinationCard>
        </DestinationItem>
      ))}
    </DestinationGrid>
  )
}

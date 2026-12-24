import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardNote,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "@prismshadow/penguin-kit"

const places = [
  { app: "models", title: "Models" },
  { app: "plugins", title: "Plugins", note: "3 updates" },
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
          <DestinationCard aria-label={place.note ? `${place.title}, ${place.note}` : undefined}>
            <DestinationCardTitle>{place.title}</DestinationCardTitle>
            <DestinationCardIcon>
              <AppIcon app={place.app} size={28} />
            </DestinationCardIcon>
            {place.note && <DestinationCardNote>{place.note}</DestinationCardNote>}
          </DestinationCard>
        </DestinationItem>
      ))}
    </DestinationGrid>
  )
}

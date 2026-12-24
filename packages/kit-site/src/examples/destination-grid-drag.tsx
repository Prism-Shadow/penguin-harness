import * as React from "react"
import {
  AppIcon,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
  DragRoom,
  useDrag,
} from "@prismshadow/penguin-kit"

const places = [
  { app: "terminal", title: "Terminal" },
  { app: "models", title: "Models" },
  { app: "plugins", title: "Plugins" },
  { app: "machines", title: "Machines" },
  { app: "usage", title: "Cost Center" },
]

/** Drag a card: the others make room, and letting go puts it there. */
export function DestinationGridDrag() {
  const [order, setOrder] = React.useState(places)
  const room = React.useRef<DragRoom | null>(null)
  const drag = useDrag<string>({
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>("li[data-app]")
      return element && { element, item: element.dataset.app!, picture: element.querySelector("button") }
    },
    onStart: ({ element }) => {
      const grid = element.parentElement!
      room.current = new DragRoom(grid, grid.querySelectorAll<HTMLElement>("li"), element)
    },
    onMove: ({ x, y, element }) => {
      const under = room.current?.at(x, y)
      if (under && under.element !== element) room.current?.open(under.index)
    },
    onDrop: ({ item }) => {
      const to = room.current!.index
      room.current!.close(false)
      setOrder((now) => {
        const next = now.filter((place) => place.app !== item)
        next.splice(to, 0, now.find((place) => place.app === item)!)
        return next
      })
    },
    onEnd: (_source, dropped) => {
      if (!dropped) room.current?.close()
    },
  })
  return (
    <DestinationGrid aria-label="Apps" className="w-full max-w-2xl" {...drag.props}>
      {order.map((place) => (
        <DestinationItem key={place.app} data-app={place.app}>
          <DestinationCard>
            <DestinationCardTitle>{place.title}</DestinationCardTitle>
            <DestinationCardIcon>
              <AppIcon app={place.app} size={28} />
            </DestinationCardIcon>
          </DestinationCard>
        </DestinationItem>
      ))}
    </DestinationGrid>
  )
}

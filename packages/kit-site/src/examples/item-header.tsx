
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const models = [
  {
    name: "Claude Opus 5.5",
    description: "Default for new sessions",
    image:
      "https://images.unsplash.com/photo-1650804068570-7fb2e3dbf888?q=80&w=640&auto=format&fit=crop",
    credit: "Valeria Reverdo on Unsplash",
  },
  {
    name: "Claude Sonnet 5.5",
    description: "Faster, under half the price",
    image:
      "https://images.unsplash.com/photo-1610280777472-54133d004c8c?q=80&w=640&auto=format&fit=crop",
    credit: "Michael Oeser on Unsplash",
  },
  {
    name: "Claude Haiku 5.5",
    description: "Cheapest per token",
    image:
      "https://images.unsplash.com/photo-1602146057681-08560aee8cde?q=80&w=640&auto=format&fit=crop",
    credit: "Cherry Laithang on Unsplash",
  },
]

export function ItemHeaderDemo() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <ItemGroup className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {models.map((model) => (
          <Item key={model.name} variant="outline" className="sm:content-start">
            {/* Below sm the cards stack, so each one turns into a row with a
                thumbnail beside the name instead of a full-width image on top. */}
            <ItemMedia variant="image" className="size-12 sm:hidden">
              <img
                src={model.image}
                alt=""
                width={48}
                height={48}
                className="object-cover"
              />
            </ItemMedia>
            <ItemHeader className="max-sm:hidden">
              <img
                src={model.image}
                alt=""
                width={128}
                height={128}
                className="aspect-square w-full rounded-sm object-cover"
              />
            </ItemHeader>
            <ItemContent>
              <ItemTitle>{model.name}</ItemTitle>
              <ItemDescription>{model.description}</ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}

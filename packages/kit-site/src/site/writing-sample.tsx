import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  toast,
} from "@prismshadow/penguin-kit"

/** One screen in two wordings: the pictures of a do and a don't bring only the words. */
export function WritingSample({
  cards,
  item,
  action,
  answer,
}: {
  cards: readonly { title: string; description: string }[]
  item: { title: string; description: string }
  action: string
  answer: string
}) {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((card) => (
          <Card key={card.title} size="sm">
            <CardHeader>
              <CardTitle>{card.title}</CardTitle>
              <CardDescription>{card.description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Item variant="outline" size="sm" className="flex-col items-start @sm/art:flex-row @sm/art:items-center">
        <ItemContent>
          <ItemTitle>{item.title}</ItemTitle>
          <ItemDescription>{item.description}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm" onClick={() => toast(answer)}>
            {action}
          </Button>
        </ItemActions>
      </Item>
      {/* The toast the button raises, drawn in place so the pair reads without a click. */}
      <Card variant="floating" className="self-end">
        <CardContent className="py-3 font-medium">{answer}</CardContent>
      </Card>
    </div>
  )
}

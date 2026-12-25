import { Item, ItemActions, ItemContent, ItemTitle, Link } from "@prismshadow/penguin-kit"

export default function LinkStandalone() {
  return (
    <Item variant="outline" className="max-w-sm">
      <ItemContent>
        <ItemTitle>API key</ItemTitle>
      </ItemContent>
      <ItemActions className="gap-4">
        <Link variant="standalone" href="#keys">
          Manage keys
        </Link>
        <Link variant="standalone" href="https://console.anthropic.com" external>
          Get a key
        </Link>
      </ItemActions>
    </Item>
  )
}

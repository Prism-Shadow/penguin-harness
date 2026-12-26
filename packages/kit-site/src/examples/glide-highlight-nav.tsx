import { GlideHighlight, Item, ItemTitle } from "@prismshadow/penguin-kit"

const links = ["Overview", "Chats", "Agents", "Machines", "Settings"]

export default function GlideHighlightNav() {
  return (
    <nav aria-label="Workspace" className="scroll-fade-x scrollbar-none max-w-full overflow-x-auto">
      <GlideHighlight restSelector="[aria-current=page]" className="grid w-max auto-cols-max grid-flow-col gap-1">
        {links.map((l, i) => (
          <Item key={l} size="xs" render={<a href="#" aria-current={i === 1 ? "page" : undefined} />}>
            <ItemTitle>{l}</ItemTitle>
          </Item>
        ))}
      </GlideHighlight>
    </nav>
  )
}

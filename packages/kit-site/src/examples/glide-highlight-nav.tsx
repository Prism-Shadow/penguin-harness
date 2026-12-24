import { Button, GlideHighlight } from "@prismshadow/penguin-kit"

const links = ["Overview", "Chats", "Agents", "Machines", "Settings"]

export default function GlideHighlightNav() {
  return (
    <nav aria-label="Workspace" className="scroll-fade-x scrollbar-none max-w-full overflow-x-auto">
      <GlideHighlight restSelector="[aria-current=page]" className="flex w-max gap-1">
        {links.map((l, i) => (
          <Button
            key={l}
            variant="ghost"
            nativeButton={false}
            render={<a href="#" />}
            aria-current={i === 1 ? "page" : undefined}
          >
            {l}
          </Button>
        ))}
      </GlideHighlight>
    </nav>
  )
}

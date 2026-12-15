import { GlideHighlight } from "@prismshadow/penguin-kit"

const links = ["Overview", "Sessions", "Agents", "Machines", "Settings"]

export default function GlideHighlightNav() {
  return (
    <nav aria-label="Workspace" className="scroll-fade-x scrollbar-none max-w-full overflow-x-auto">
      <GlideHighlight restSelector="[aria-current=page]" className="flex w-max gap-1">
        {links.map((l, i) => (
          <a
            key={l}
            href="#"
            aria-current={i === 1 ? "page" : undefined}
            className="text-muted-foreground aria-[current=page]:text-foreground rounded-md px-3 py-1.5 text-sm font-medium transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {l}
          </a>
        ))}
      </GlideHighlight>
    </nav>
  )
}

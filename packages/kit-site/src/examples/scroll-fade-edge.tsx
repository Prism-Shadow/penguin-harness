import { Item, ItemTitle } from "@prismshadow/penguin-kit"

// The newest sessions first, as in demo-data's sessionList (the Windows installer one is too long a title here).
const items = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
  "Release checklist for 0.3",
]

// Session filters, as in the horizontal demo
const tags = [
  "All chats",
  "Running",
  "Waiting for you",
  "Done",
  "Failed",
  "Scheduled",
  "penguin-harness",
  "theme-pack",
  "docs",
]

export function ScrollFadeEdge() {
  return (
    <div className="mx-auto flex max-w-xs min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="h-36 scroll-fade-t scrollbar-none overflow-y-auto">
          <ScrollFadeEdgeItems />
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-t
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="h-36 scroll-fade-b scrollbar-none overflow-y-auto">
          <ScrollFadeEdgeItems />
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-b
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="scroll-fade-s scrollbar-none overflow-x-auto">
          <ScrollFadeEdgeTags />
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-s
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="scroll-fade-e scrollbar-none overflow-x-auto">
          <ScrollFadeEdgeTags />
        </div>
        <p className="text-center font-mono text-xs text-muted-foreground">
          scroll-fade-e
        </p>
      </div>
    </div>
  )
}

function ScrollFadeEdgeItems() {
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((item) => (
        <Item key={item} variant="muted" size="sm">
              <ItemTitle>{item}</ItemTitle>
            </Item>
      ))}
    </div>
  )
}

function ScrollFadeEdgeTags() {
  return (
    <div className="flex w-max gap-1.5">
      {tags.map((tag) => (
        <Item key={tag} variant="muted" size="sm" className="w-max">
              <ItemTitle>{tag}</ItemTitle>
            </Item>
      ))}
    </div>
  )
}

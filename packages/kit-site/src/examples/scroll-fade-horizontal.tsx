import { Item, ItemTitle } from "@prismshadow/penguin-kit"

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
  "Opus",
  "Sonnet",
  "Haiku",
]

export function ScrollFadeHorizontal() {
  return (
    <div className="mx-auto w-full max-w-xs">
      <div className="scroll-fade-x scrollbar-none overflow-x-auto">
        <div className="flex w-max gap-1.5">
          {tags.map((tag) => (
            <Item key={tag} variant="muted" size="sm" className="w-max">
              <ItemTitle>{tag}</ItemTitle>
            </Item>
          ))}
        </div>
      </div>
    </div>
  )
}

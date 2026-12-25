import { useState } from "react"
import { OctagonPauseIcon } from "lucide-react"

import {
  Board,
  BoardCard,
  BoardCardFact,
  BoardCardFooter,
  BoardCardMeta,
  BoardCardNotice,
  BoardCardTitle,
  BoardColumn,
  BoardColumnContent,
  BoardColumnCount,
  BoardColumnHeader,
  BoardColumnTitle,
  useDrag,
} from "@prismshadow/penguin-kit"

const stages = ["To do", "In progress", "Done"]

const start = [
  { id: "notes", title: "Write the release notes", owner: "Mina", due: "Jun 12", stage: "In progress" },
  { id: "keys", title: "Sign the macOS build", owner: "Theo", late: "2 days late", stage: "In progress" },
  { id: "docs", title: "Translate the install guide", owner: "Ana", due: "Jun 14", held: "The last two pages are still being written", stage: "In progress" },
  { id: "tag", title: "Tag the release", owner: "Theo", due: "Jun 15", stage: "To do" },
]

export function BoardDemo() {
  const [cards, setCards] = useState(start)
  const [carried, setCarried] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const drag = useDrag<string>({
    touch: true,
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>("[data-card]")
      return element && { element, item: element.dataset.card! }
    },
    onStart: ({ item }) => setCarried(item),
    onMove: ({ target }) => setOver(target?.closest<HTMLElement>("[data-stage]")?.dataset.stage ?? null),
    onDrop: ({ item, target }) => {
      const stage = target?.closest<HTMLElement>("[data-stage]")?.dataset.stage
      if (!stage) return
      setCards((was) => was.map((card) => (card.id === item ? { ...card, stage } : card)))
      return () => document.querySelector<HTMLElement>(`[data-card="${item}"]`)
    },
    onEnd: () => {
      setCarried(null)
      setOver(null)
    },
  })
  return (
    <div ref={drag.areaRef} {...drag.props} className="h-96 w-full max-w-3xl">
      <Board>
        {stages.map((stage) => {
          const held = cards.filter((card) => card.stage === stage)
          const from = cards.find((card) => card.id === carried)?.stage
          return (
            <BoardColumn
              key={stage}
              data-stage={stage}
              aria-label={stage}
              empty={held.length === 0}
              drop={carried === null || from === stage ? undefined : over === stage ? "over" : "can"}
            >
              <BoardColumnHeader>
                <BoardColumnTitle>{stage}</BoardColumnTitle>
                <BoardColumnCount>{held.length}</BoardColumnCount>
              </BoardColumnHeader>
              {held.length > 0 && (
                <BoardColumnContent>
                  {held.map((card) => (
                    <BoardCard key={card.id} data-card={card.id}>
                      <BoardCardTitle>{card.title}</BoardCardTitle>
                      {card.held && (
                        <BoardCardNotice>
                          <OctagonPauseIcon aria-hidden />
                          {card.held}
                        </BoardCardNotice>
                      )}
                      <BoardCardFooter>
                        {card.owner}
                        <BoardCardMeta>
                          <BoardCardFact urgent={card.late !== undefined}>{card.late ?? card.due}</BoardCardFact>
                        </BoardCardMeta>
                      </BoardCardFooter>
                    </BoardCard>
                  ))}
                </BoardColumnContent>
              )}
            </BoardColumn>
          )
        })}
      </Board>
    </div>
  )
}

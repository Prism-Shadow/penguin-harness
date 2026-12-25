# Board

Cards in columns, one column for each stage of a piece of work.

Import from `@prismshadow/penguin-kit`: `Board`, `BoardColumn`, `BoardColumnHeader`, `BoardColumnTitle`, `BoardColumnCount`, `BoardColumnContent`, `BoardCard`, `BoardCardNotice`, `BoardCardTitle`, `BoardCardDescription`, `BoardCardFooter`, `BoardCardAsk`, `BoardCardMeta`, `BoardCardFact`.

## Props

- **BoardColumn** `empty?: boolean`, `drop?: "can" | "over"`
- **BoardCardFact** `urgent?: boolean`

## Usage

```tsx
import {
  Board,
  BoardCard,
  BoardCardFooter,
  BoardCardTitle,
  BoardColumn,
  BoardColumnContent,
  BoardColumnCount,
  BoardColumnHeader,
  BoardColumnTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Board>
  <BoardColumn aria-label="In progress">
    <BoardColumnHeader>
      <BoardColumnTitle>In progress</BoardColumnTitle>
      <BoardColumnCount>1</BoardColumnCount>
    </BoardColumnHeader>
    <BoardColumnContent>
      <BoardCard>
        <BoardCardTitle>Write the release notes</BoardCardTitle>
        <BoardCardFooter>Mina</BoardCardFooter>
      </BoardCard>
    </BoardColumnContent>
  </BoardColumn>
</Board>
```

Give the board a height: each column scrolls by itself under its title. In a page, put it into a [PageFrameBleed](page-header.md), which scrolls sideways where the columns do not all fit.

## Composition

```text
Board
└── BoardColumn
    ├── BoardColumnHeader
    │   ├── BoardColumnTitle
    │   └── BoardColumnCount
    └── BoardColumnContent
        └── BoardCard
            ├── BoardCardTitle
            ├── BoardCardNotice
            ├── BoardCardDescription
            └── BoardCardFooter
                ├── BoardCardAsk
                └── BoardCardMeta
                    └── BoardCardFact
```

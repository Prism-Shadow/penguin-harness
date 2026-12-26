# Page Header

A page’s title, description and actions.

Import from `@prismshadow/penguin-kit`: `fitPageHeaders`, `PageBar`, `PageFrame`, `PageFrameBleed`, `PageHeader`, `PageHeaderMedia`, `PageHeaderContent`, `PageHeaderTitle`, `PageHeaderDescription`, `PageHeaderActions`, `PageHeaderSecondary`, `PageHeaderMore`.

## Props

- **PageBar** `disabled?: boolean`, `windowDrag?: boolean`
- **PageFrame** `width?: "default" | "full"`, `contentClassName?: string`
- **PageHeader** `size?: "default" | "md" | "sm"`

## Usage

```tsx
import {
  Button,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<PageHeader>
  <PageHeaderContent>
    <PageHeaderTitle>Agents</PageHeaderTitle>
    <PageHeaderDescription>3 agents</PageHeaderDescription>
  </PageHeaderContent>
  <PageHeaderActions>
    <Button>New agent</Button>
  </PageHeaderActions>
</PageHeader>
```

## Composition

```text
PageFrame
├── PageHeader
│   ├── PageHeaderMedia
│   ├── PageHeaderContent
│   │   ├── PageHeaderTitle
│   │   └── PageHeaderDescription
│   └── PageHeaderActions
│       ├── PageHeaderSecondary
│       └── PageHeaderMore
└── PageFrameBleed
```

`PageFrame` is the frame of a top-level page: the page’s scroller and one centered column inside it. Put the `PageHeader` first, then the page’s sections. Every page in a frame has the same width and padding, and the scrollbar’s room is always reserved (on both sides in a window of 48rem or more), so a title keeps its place from page to page.

The actions stand beside the title while they all fit there. When they don’t, they go under it, with a search field on a line of its own. Only the `PageHeaderSecondary` actions that still have no room go into the “…” menu.

There is no width to set for this. The header measures its actions, and does so again when their words or the text size change.

`PageHeaderMore` holds the actions that are always in that menu. The menu is drawn only when it has something in it, so write each action once and give the page no more menu of its own.

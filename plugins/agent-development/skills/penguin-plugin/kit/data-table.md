# Data Table

Sortable, filterable tables built with TanStack Table.

Import from `@prismshadow/penguin-kit`: .

## Prerequisites

The table shows chats. The data looks like this:

```tsx
type Session = {
  id: string
  cost: number
  status: "running" | "waiting" | "done" | "failed"
  title: string
}

export const sessions: Session[] = [
  {
    id: "ses_7q4n2",
    cost: 3.71,
    status: "running",
    title: "Migrate settings forms to Field",
  },
  {
    id: "ses_3m9x7",
    cost: 0.71,
    status: "waiting",
    title: "Fix flaky e2e in session list",
  },
  // ...
]
```

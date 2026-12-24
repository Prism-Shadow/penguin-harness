# Tabs

Switch between views of the same thing, one panel at a time.

Import from `@prismshadow/penguin-kit`: `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`, `tabsListVariants`.

## Props

- **Tabs** `value?: any`, `defaultValue?: any`, `orientation?: "horizontal" | "vertical"`, `onValueChange?: (value: any) => void`
- **TabsList** `activateOnFocus?: boolean`, `loopFocus?: boolean`, `variant?: "default" | "line"`, `overflow?: "menu" | "scroll"`
- **TabsTrigger** `value: any`, `disabled?: boolean`
- **TabsContent** `value: any`, `keepMounted?: boolean`

## Usage

```tsx
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"
```

```tsx
<Tabs defaultValue="sessions" className="w-[400px]">
  <TabsList>
    <TabsTrigger value="sessions">Sessions</TabsTrigger>
    <TabsTrigger value="usage">Usage</TabsTrigger>
  </TabsList>
  <TabsContent value="sessions">3 running, 1 waiting for approval.</TabsContent>
  <TabsContent value="usage">$104.40 across 3 projects this month.</TabsContent>
</Tabs>
```

Switching tabs fades the panels through, and the box glides to the new panel’s height, so a dialog or popover around the tabs grows and shrinks instead of jumping. The pill and the underline slide to the chosen tab.

## Composition

Use the following composition to build `Tabs`:

```text
Tabs
├── TabsList
│   ├── TabsTrigger
│   └── TabsTrigger
├── TabsContent
└── TabsContent
```

## Line

Use the `variant="line"` prop on `TabsList` for a line style.

**This differs from shadcn/ui.** The underline is one indicator that slides to the active tab, so `after:` classes on a trigger do nothing. Style `[data-slot=tabs-indicator]` from the list instead:

```tsx
<Tabs defaultValue="sessions">
  <TabsList
    variant="line"
    className="[&_[data-slot=tabs-indicator]]:bg-primary"
  >
    <TabsTrigger value="sessions">Sessions</TabsTrigger>
    <TabsTrigger value="usage">Usage</TabsTrigger>
  </TabsList>
</Tabs>
```

## A whole example

```tsx
import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function TabsLine() {
  return (
    <Tabs defaultValue="sessions">
      <TabsList variant="line">
        <TabsTrigger value="sessions">Chats</TabsTrigger>
        <TabsTrigger value="usage">Usage</TabsTrigger>
        <TabsTrigger value="machines">Machines</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
```

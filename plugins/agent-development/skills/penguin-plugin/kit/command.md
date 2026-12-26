# Command

A searchable list of actions, opened from the keyboard.

Import from `@prismshadow/penguin-kit`: `Command`, `CommandDialog`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandShortcut`, `CommandSeparator`.

## Props

- **Command** `variant?: "default" | "plain"`
- **CommandDialog** `modal?: "trap-focus" | boolean`, `disablePointerDismissal?: boolean`, `onOpenChange?: (open: boolean) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`, `title?: string`, `description?: string`, `showCloseButton?: boolean`, `variant?: "default" | "search"`
- **CommandItem** `indicator?: boolean`

## Usage

```tsx
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@prismshadow/penguin-kit"
```

```tsx
<Command className="max-w-sm">
  <CommandInput placeholder="Type a command or search…" />
  <CommandList>
    <CommandEmpty>No results found.</CommandEmpty>
    <CommandGroup heading="Suggestions">
      <CommandItem>New chat</CommandItem>
      <CommandItem>Switch model</CommandItem>
      <CommandItem>Review approvals</CommandItem>
    </CommandGroup>
    <CommandSeparator />
    <CommandGroup heading="Settings">
      <CommandItem>Machines</CommandItem>
      <CommandItem>Usage and budget</CommandItem>
      <CommandItem>Settings</CommandItem>
    </CommandGroup>
  </CommandList>
</Command>
```

## Composition

Use the following composition to build a `Command`:

```text
Command
├── CommandInput
└── CommandList
    ├── CommandEmpty
    ├── CommandGroup
    │   ├── CommandItem
    │   └── CommandItem
    ├── CommandSeparator
    └── CommandGroup
        ├── CommandItem
        └── CommandItem
```

## A whole example

```tsx
import {
  BotIcon,
  GaugeIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
  ShieldCheckIcon,
} from "lucide-react"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@prismshadow/penguin-kit"

export function CommandDemo() {
  return (
    <Command className="max-w-sm">
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Suggestions">
          <CommandItem>
            <PlusIcon />
            <span>New chat</span>
          </CommandItem>
          <CommandItem>
            <BotIcon />
            <span>Switch model</span>
          </CommandItem>
          <CommandItem disabled>
            <ShieldCheckIcon />
            <span>Review approvals</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Settings">
          <CommandItem>
            <ServerIcon />
            <span>Machines</span>
            <CommandShortcut>⌥⌘M</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <GaugeIcon />
            <span>Usage and budget</span>
            <CommandShortcut>⌘U</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <SettingsIcon />
            <span>Settings</span>
            <CommandShortcut>⌘,</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
```

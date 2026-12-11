import { BotIcon, HistoryIcon, PlusIcon, SearchIcon, ServerIcon, SettingsIcon } from "lucide-react"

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

export function CommandWithGroups() {
  return (
    <Command className="max-w-sm rounded-lg border">
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Sessions">
          <CommandItem>
            <PlusIcon />
            <span>New session</span>
            <CommandShortcut>⌘N</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <HistoryIcon />
            <span>Resume last session</span>
          </CommandItem>
          <CommandItem>
            <SearchIcon />
            <span>Search sessions</span>
            <CommandShortcut>⌘K</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Project">
          <CommandItem>
            <BotIcon />
            <span>Switch model</span>
            <CommandShortcut>⌘M</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <ServerIcon />
            <span>Switch machine</span>
          </CommandItem>
          <CommandItem>
            <SettingsIcon />
            <span>Project settings</span>
            <CommandShortcut>⌘,</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

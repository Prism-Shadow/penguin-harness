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
    <Command className="max-w-sm rounded-lg border">
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Suggestions">
          <CommandItem>
            <PlusIcon />
            <span>New session</span>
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

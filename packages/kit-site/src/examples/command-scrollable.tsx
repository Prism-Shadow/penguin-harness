import {
  ArchiveIcon,
  BellIcon,
  BotIcon,
  BrainIcon,
  CircleHelpIcon,
  GaugeIcon,
  GitBranchIcon,
  HistoryIcon,
  KeyRoundIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  ServerIcon,
  SettingsIcon,
  ShareIcon,
  ShieldCheckIcon,
  WrenchIcon,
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

export function CommandManyItems() {
  return (
    <Command className="max-w-sm rounded-lg border">
      <CommandInput placeholder="Type a command or search…" />
      <CommandList className="max-h-72">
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
          <CommandItem>
            <GitBranchIcon />
            <span>Branch session</span>
          </CommandItem>
          <CommandItem>
            <ShareIcon />
            <span>Share session</span>
          </CommandItem>
          <CommandItem>
            <ArchiveIcon />
            <span>Archive session</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Agent">
          <CommandItem>
            <BotIcon />
            <span>Switch model</span>
            <CommandShortcut>⌘M</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <BrainIcon />
            <span>Change thinking level</span>
          </CommandItem>
          <CommandItem>
            <WrenchIcon />
            <span>Manage tools</span>
          </CommandItem>
          <CommandItem>
            <ShieldCheckIcon />
            <span>Review approvals</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Machines">
          <CommandItem>
            <ServerIcon />
            <span>Switch machine</span>
          </CommandItem>
          <CommandItem>
            <PlusIcon />
            <span>Add machine</span>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Account">
          <CommandItem>
            <GaugeIcon />
            <span>Usage and budget</span>
            <CommandShortcut>⌘U</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <ReceiptIcon />
            <span>Cost by Project</span>
          </CommandItem>
          <CommandItem>
            <BellIcon />
            <span>Notifications</span>
          </CommandItem>
          <CommandItem>
            <KeyRoundIcon />
            <span>API keys</span>
          </CommandItem>
          <CommandItem>
            <SettingsIcon />
            <span>Settings</span>
            <CommandShortcut>⌘,</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <CircleHelpIcon />
            <span>Help</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

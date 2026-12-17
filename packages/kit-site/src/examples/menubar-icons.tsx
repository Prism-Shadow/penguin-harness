import {
  ArchiveIcon,
  FolderIcon,
  LinkIcon,
  PlusIcon,
  SettingsIcon,
  TrashIcon,
} from "lucide-react"

import {
  Menubar,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "@prismshadow/penguin-kit"

export function MenubarIcons() {
  return (
    <Menubar className="w-72">
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem>
            <PlusIcon />
            New chat <MenubarShortcut>⌘N</MenubarShortcut>
          </MenubarItem>
          <MenubarItem>
            <FolderIcon />
            Open Project…
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem>
            <SettingsIcon />
            Settings <MenubarShortcut>⌘,</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger>Chat</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            <MenubarItem>
              <LinkIcon />
              Copy link
            </MenubarItem>
            <MenubarItem>
              <ArchiveIcon />
              Archive chat
            </MenubarItem>
            <MenubarSeparator />
            <MenubarItem variant="destructive">
              <TrashIcon />
              Delete chat
            </MenubarItem>
          </MenubarGroup>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  )
}

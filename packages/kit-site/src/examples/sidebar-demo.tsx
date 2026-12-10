"use client"

import * as React from "react"
// PenguinHarness’s own sidebar: Kubai, destinations in the colour style and controls in line (NavIcon).
import {
  BellIcon,
  BookOpenIcon,
  BotIcon,
  ChartBarIcon,
  CpuIcon,
  FolderIcon,
  LaptopIcon,
  MessageCircleIcon,
  ServerIcon,
  SettingsIcon,
  UserIcon,
} from "kubai-icons-react"
import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LogOutIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SidebarIcon,
  TrashIcon,
  type KubaiIconComponent,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@prismshadow/penguin-kit"
import { Separator } from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit"

import { machines, person, projects } from "../blocks/demo-data"

const data = {
  user: { ...person, avatar: "/avatars/02.png" },
  machines: [
    { name: "This Mac", logo: LaptopIcon, detail: `Online · ${machines.local.sessions} sessions` },
    { name: machines.buildBox.name, logo: ServerIcon, detail: `Online · ${machines.buildBox.sessions} sessions` },
    { name: machines.gpuRunner.name, logo: CpuIcon, detail: "Offline" },
  ],
  navMain: [
    {
      title: "Sessions",
      url: "#",
      icon: MessageCircleIcon,
      isActive: true,
      items: [
        { title: "Running", url: "#", isActive: true },
        { title: "Waiting for you", url: "#" },
        { title: "Scheduled", url: "#" },
      ],
    },
    {
      title: "Agents",
      url: "#",
      icon: BotIcon,
      items: [
        { title: "Coder", url: "#" },
        { title: "Reviewer", url: "#" },
        { title: "Planner", url: "#" },
      ],
    },
    {
      title: "Docs",
      url: "#",
      icon: BookOpenIcon,
      items: [
        { title: "Getting started", url: "#" },
        { title: "Changelog", url: "#" },
      ],
    },
    {
      title: "Settings",
      url: "#",
      icon: SettingsIcon,
      items: [
        { title: "General", url: "#" },
        { title: "Models", url: "#" },
        { title: "Usage limits", url: "#" },
      ],
    },
  ],
  projects: projects.map((name) => ({ name, url: "#", icon: FolderIcon })),
}

function MachineSwitcher({
  machines,
}: {
  machines: {
    name: string
    logo: KubaiIconComponent
    detail: string
  }[]
}) {
  const { isMobile } = useSidebar()
  const [activeMachine, setActiveMachine] = React.useState(machines[0])

  if (!activeMachine) {
    return null
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <NavIcon icon={activeMachine.logo} />
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{activeMachine.name}</span>
              <span className="truncate text-xs">{activeMachine.detail}</span>
            </div>
            <NavIcon icon={ChevronsUpDownIcon} className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Machines
              </DropdownMenuLabel>
              {machines.map((machine, index) => (
                <DropdownMenuItem
                  key={machine.name}
                  onClick={() => setActiveMachine(machine)}
                  className="gap-2 p-2"
                >
                  <div className="flex size-6 items-center justify-center rounded-md border">
                    <NavIcon icon={machine.logo} box={14} />
                  </div>
                  {machine.name}
                  <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem className="gap-2 p-2">
                <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                  <NavIcon icon={PlusIcon} />
                </div>
                <div className="font-medium text-muted-foreground">
                  Add machine
                </div>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function NavMain({
  items,
}: {
  items: {
    title: string
    url: string
    icon?: KubaiIconComponent
    isActive?: boolean
    items?: {
      title: string
      url: string
      isActive?: boolean
    }[]
  }[]
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Workspace</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => (
          <Collapsible
            key={item.title}
            defaultOpen={item.isActive}
            className="group/collapsible"
            render={<SidebarMenuItem />}
          >
            <CollapsibleTrigger
              render={<SidebarMenuButton tooltip={item.title} />}
            >
              {item.icon && <NavIcon icon={item.icon} />}
              <span>{item.title}</span>
              <NavIcon icon={ChevronRightIcon} className="ml-auto motion-chevron group-data-open/collapsible:rotate-90" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarMenuSub>
                {item.items?.map((subItem) => (
                  <SidebarMenuSubItem key={subItem.title}>
                    <SidebarMenuSubButton render={<a href={subItem.url} />} isActive={subItem.isActive}>
                      <span>{subItem.title}</span>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            </CollapsibleContent>
          </Collapsible>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

function NavProjects({
  projects,
}: {
  projects: {
    name: string
    url: string
    icon: KubaiIconComponent
  }[]
}) {
  const { isMobile } = useSidebar()

  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Projects</SidebarGroupLabel>
      <SidebarMenu>
        {projects.map((item) => (
          <SidebarMenuItem key={item.name}>
            <SidebarMenuButton render={<a href={item.url} />}>
              <NavIcon icon={item.icon} />
              <span>{item.name}</span>
            </SidebarMenuButton>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuAction showOnHover />}>
                <NavIcon icon={MoreHorizontalIcon} />
                <span className="sr-only">More</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-48 rounded-lg"
                side={isMobile ? "bottom" : "right"}
                align={isMobile ? "end" : "start"}
              >
                <DropdownMenuItem>
                  <NavIcon icon={FolderIcon} className="text-muted-foreground" />
                  <span>Open project</span>
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <NavIcon icon={PlusIcon} className="text-muted-foreground" />
                  <span>New session here</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem>
                  <NavIcon icon={TrashIcon} className="text-muted-foreground" />
                  <span>Remove project</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        ))}
        <SidebarMenuItem>
          <SidebarMenuButton className="text-sidebar-foreground/70">
            <NavIcon icon={MoreHorizontalIcon} className="text-sidebar-foreground/70" />
            <span>More</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  )
}

function NavUser({
  user,
}: {
  user: {
    name: string
    initials: string
    email: string
    avatar: string
  }
}) {
  const { isMobile } = useSidebar()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            <Avatar className="h-8 w-8 rounded-lg">
              <AvatarImage src={user.avatar} alt={user.name} />
              <AvatarFallback className="rounded-lg">{user.initials}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-xs">{user.email}</span>
            </div>
            <NavIcon icon={ChevronsUpDownIcon} className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <Avatar className="h-8 w-8 rounded-lg">
                    <AvatarImage src={user.avatar} alt={user.name} />
                    <AvatarFallback className="rounded-lg">{user.initials}</AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{user.name}</span>
                    <span className="truncate text-xs">{user.email}</span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <NavIcon icon={UserIcon} />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem>
                <NavIcon icon={ChartBarIcon} />
                Usage
              </DropdownMenuItem>
              <DropdownMenuItem>
                <NavIcon icon={BellIcon} />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <NavIcon icon={LogOutIcon} />
                Log out
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export default function AppSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon" {...props}>
        <SidebarHeader>
          <MachineSwitcher machines={data.machines} />
        </SidebarHeader>
        <SidebarContent>
          <NavMain items={data.navMain} />
          <NavProjects projects={data.projects} />
        </SidebarContent>
        <SidebarFooter>
          <NavUser user={data.user} />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      {/* The page beside the sidebar, as in ui.shadcn.com's blocks: on a phone the sidebar is a
          sheet behind the trigger, and this is what fills the preview. */}
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 px-4">
          <SidebarTrigger className="-ml-1">
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem className="hidden md:block">
                <BreadcrumbLink href="#">Sessions</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem>
                <BreadcrumbPage>Running</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
          <div className="grid auto-rows-min gap-4 md:grid-cols-3">
            <div className="bg-muted/50 aspect-video rounded-xl" />
            <div className="bg-muted/50 aspect-video rounded-xl" />
            <div className="bg-muted/50 aspect-video rounded-xl" />
          </div>
          <div className="bg-muted/50 min-h-48 flex-1 rounded-xl" />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

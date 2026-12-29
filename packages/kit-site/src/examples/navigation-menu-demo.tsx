"use client"

import * as React from "react"
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
} from "lucide-react"

import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "@prismshadow/penguin-kit"

import { machines as demo, pluginUpdates } from "../blocks/demo-data"

// The three machines from the shared demo data, with their sessions.
const machines: { title: string; href: string; description: string }[] = [
  { title: "This machine", href: "#machines/this-mac", description: `Online, ${demo.local.sessions} chats` },
  { title: demo.buildBox.name, href: "#machines/build-box-02", description: `Online, ${demo.buildBox.sessions} chats` },
  { title: demo.gpuRunner.name, href: "#machines/gpu-runner", description: `Offline, last seen ${demo.gpuRunner.lastSeen.en}` },
]

export default function NavigationMenuDemo() {
  return (
    <NavigationMenu>
      <NavigationMenuList className="flex-wrap">
        <NavigationMenuItem>
          <NavigationMenuTrigger>Agents</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="w-72 sm:w-96">
              <ListItem href="#agents/coder" title="Coder">
                Writes and runs the code
              </ListItem>
              <ListItem href="#agents/reviewer" title="Reviewer">
                Runs on every pull request
              </ListItem>
              <ListItem href="#agents/planner" title="Planner">
                Breaks a task into steps
              </ListItem>
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Machines</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="grid w-72 gap-2 sm:w-100 sm:grid-cols-2">
              {machines.map((machine) => (
                <ListItem key={machine.title} title={machine.title} href={machine.href}>
                  {machine.description}
                </ListItem>
              ))}
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Plugins</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="grid w-50">
              <li>
                <NavigationMenuLink
                  render={
                    <a href="#" className="flex-row items-center gap-2" />
                  }
                >
                  <CircleCheckIcon />
                  Installed
                </NavigationMenuLink>
                <NavigationMenuLink
                  render={
                    <a href="#" className="flex-row items-center gap-2" />
                  }
                >
                  <CircleAlertIcon />
                  {`${pluginUpdates} updates`}
                </NavigationMenuLink>
                <NavigationMenuLink
                  render={
                    <a href="#" className="flex-row items-center gap-2" />
                  }
                >
                  <CircleDashedIcon />
                  Disabled
                </NavigationMenuLink>
              </li>
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            render={<a href="#docs" />}
            className={navigationMenuTriggerStyle()}
          >
            Docs
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  )
}

function ListItem({
  title,
  children,
  href,
  ...props
}: React.ComponentPropsWithoutRef<"li"> & { href: string }) {
  return (
    <li {...props}>
      <NavigationMenuLink render={<a href={href} />}>
        <div className="flex flex-col gap-1 text-sm">
          <div className="leading-none font-medium">{title}</div>
          <div className="line-clamp-2 text-muted-foreground">{children}</div>
        </div>
      </NavigationMenuLink>
    </li>
  )
}

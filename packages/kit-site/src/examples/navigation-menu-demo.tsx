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

const machines: { title: string; href: string; description: string }[] = [
  { title: "This Mac", href: "#machines/this-mac", description: "Online, 2 sessions" },
  { title: "build-box-02", href: "#machines/build-box-02", description: "Online, 2 sessions" },
  { title: "gpu-runner", href: "#machines/gpu-runner", description: "Offline for 2 days" },
]

export default function NavigationMenuDemo() {
  return (
    <NavigationMenu>
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Agents</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="w-72 sm:w-96">
              <ListItem href="#agents/reviewer" title="Code reviewer">
                Runs on every pull request
              </ListItem>
              <ListItem href="#agents/release-notes" title="Release notes">
                Paused since Monday
              </ListItem>
              <ListItem href="#agents/triage" title="Triage">
                3 sessions running
              </ListItem>
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Machines</NavigationMenuTrigger>
          <NavigationMenuContent>
            <ul className="grid w-72 gap-2 sm:w-[400px] sm:grid-cols-2">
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
            <ul className="grid w-[200px]">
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
                  3 updates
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

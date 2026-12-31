"use client"

import { PlusIcon } from "lucide-react"
import * as React from "react"
import { Button } from "./button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { Item, ItemContent, ItemDescription, ItemTitle } from "./item"

/** One way to make the thing. */
interface CreateWay {
  key: string
  /** What happens: "Import a file". */
  title: string
  /** One short line: what a person gets, or has to have. */
  hint?: string
  /** The letter that runs it while the menu is open. */
  hotkey?: string
  disabled?: boolean
  onSelect: () => void
}

/**
 * The one button that makes a new thing in several ways: a plus and what it makes, and a menu of
 * the ways, the likeliest first.
 */
function CreateMenu({
  label,
  ways,
  variant = "default",
  size = "sm",
  align = "end",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children" | "variant" | "size" | "align"> & {
  /** What it makes: "New agent". */
  label: string
  ways: readonly CreateWay[]
  /** `outline` on a page whose main action is another one. */
  variant?: "default" | "outline"
  size?: "sm" | "default"
  align?: "start" | "center" | "end"
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button data-slot="create-menu" variant={variant} size={size} {...props} />}
      >
        <PlusIcon data-icon="inline-start" aria-hidden />
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        {ways.map(({ key, title, hint, hotkey, disabled, onSelect }) => (
          <DropdownMenuItem key={key} hotkey={hotkey} disabled={disabled} onClick={onSelect}>
            <Item size="xs">
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
                {hint !== undefined && <ItemDescription>{hint}</ItemDescription>}
              </ItemContent>
            </Item>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { CreateMenu, type CreateWay }

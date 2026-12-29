import type * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { CheckIcon, ChevronRightIcon } from "lucide-react"
import { MenuHotkey, hotkeyProps } from "./menu-hotkey"
import { selectToClick, type MenuSelectHandler } from "./menu-select"
import { cn } from "./utils"

// The entries that DropdownMenu, ContextMenu and Menubar have alike (Base UI's are the same ones).
// Each takes its recipe class whole, and has its `data-slot` from it, as in part.ts.

const ROW = "flex cursor-default items-center outline-hidden select-none [&_svg]:pointer-events-none [&_svg]:shrink-0"
const ENTRY = `relative ${ROW} data-disabled:pointer-events-none`

type Inset = { inset?: boolean }
type Chosen<P> = Omit<P, "onSelect"> & Inset & { onSelect?: MenuSelectHandler }

export function menuLabel(recipe: string) {
  return ({ className, inset, ...props }: MenuPrimitive.GroupLabel.Props & Inset) => (
    <MenuPrimitive.GroupLabel data-slot={recipe.slice(3)} data-inset={inset} className={cn(recipe, className)} {...props} />
  )
}

export interface MenuItemProps extends Chosen<MenuPrimitive.Item.Props> {
  variant?: "default" | "destructive"
  /**
   * The key that runs this entry while the menu is open, shown at its end: a letter (`"r"`), or
   * `"backspace"` for removing. The same letter stands for the same verb in every menu. An app-wide
   * shortcut (⌘N) is not one of these: show it with the menu's `Shortcut`.
   */
  hotkey?: string
}

export function menuItem(recipe: string, extra: string, shortcut: string) {
  return ({ onSelect, onClick, className, inset, variant = "default", hotkey, children, ...props }: MenuItemProps) => (
    <MenuPrimitive.Item
      data-slot={recipe.slice(3)}
      data-inset={inset}
      data-variant={variant}
      className={cn(recipe, ENTRY, "data-disabled:opacity-50", extra, className)}
      onClick={selectToClick(onSelect, onClick)}
      {...hotkeyProps(hotkey)}
      {...props}
    >
      {children}
      {hotkey && <MenuHotkey hotkey={hotkey} className={shortcut} />}
    </MenuPrimitive.Item>
  )
}

export function menuSubTrigger(recipe: string, extra?: string) {
  return ({ className, inset, children, ...props }: MenuPrimitive.SubmenuTrigger.Props & Inset) => (
    <MenuPrimitive.SubmenuTrigger data-slot={recipe.slice(3)} data-inset={inset} className={cn(recipe, ROW, extra, className)} {...props}>
      {children}
      <ChevronRightIcon className="pk-rtl-flip ml-auto" />
    </MenuPrimitive.SubmenuTrigger>
  )
}

/** `mark`: the props of the box its tick stands in. */
function ticked<P extends { className?: unknown; children?: React.ReactNode; onClick?: unknown }>(
  Item: React.ElementType,
  Indicator: React.ElementType,
  recipe: string,
  extra: string,
  mark: React.ComponentProps<"span"> & { "data-slot"?: string }
) {
  return ({ onSelect, onClick, className, children, inset, ...props }: Chosen<P>) => (
    <Item
      data-slot={recipe.slice(3)}
      data-inset={inset}
      className={cn(recipe, ENTRY, extra, className as string)}
      onClick={selectToClick(onSelect, onClick as React.MouseEventHandler<HTMLDivElement>)}
      {...props}
    >
      <span {...mark}>
        <Indicator>
          <CheckIcon />
        </Indicator>
      </span>
      {children}
    </Item>
  )
}

type Look = [recipe: string, extra: string, mark: React.ComponentProps<"span"> & { "data-slot"?: string }]

export const menuCheckboxItem = (...look: Look) =>
  ticked<MenuPrimitive.CheckboxItem.Props>(MenuPrimitive.CheckboxItem, MenuPrimitive.CheckboxItemIndicator, ...look)

export const menuRadioItem = (...look: Look) =>
  ticked<MenuPrimitive.RadioItem.Props>(MenuPrimitive.RadioItem, MenuPrimitive.RadioItemIndicator, ...look)

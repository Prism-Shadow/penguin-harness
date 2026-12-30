"use client"

import * as React from "react"
import { ArrowLeftIcon, ChevronDownIcon, PanelRightIcon, PlayIcon } from "lucide-react"
import { cn } from "../lib/utils"

import { Button } from "./button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { Toggle } from "./toggle"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

interface AppTitleRowAction {
  /** Used once on the row; the drawn button carries it as `data-press`. */
  id: string
  label: string
  disabled?: boolean
  onPress: () => void
}

type AppTitleRowEntry =
  | (AppTitleRowAction & {
      /** The keys that do the same on the page. */
      shortcut?: string
    })
  | {
      id: string
      label: string
      disabled?: boolean
      /** The entry opens a menu beside it, for what is needed now and then. */
      menu: readonly AppTitleRowAction[]
    }

type AppTitleRowButton =
  | (AppTitleRowAction & {
      icon?: "panel" | "play"
      /** The page's one main action. */
      primary?: boolean
      /** For a switch: it stays pressed while what it shows is open. */
      pressed?: boolean
      /** What a press does, where the label alone doesn't say it: "Hide history". */
      hint?: string
    })
  | {
      id: string
      label: string
      disabled?: boolean
      /** The button opens a menu: its entries, in groups. */
      menu: readonly (readonly AppTitleRowEntry[])[]
    }

const MESSAGE = "penguin:title-row"
const ICONS = { panel: PanelRightIcon, play: PlayIcon }

const withoutPress = ({ onPress: _, ...said }: AppTitleRowAction) => said
const saidOfEntry = (entry: AppTitleRowEntry) =>
  "menu" in entry ? { ...entry, menu: entry.menu.map(withoutPress) } : withoutPress(entry)
const saidOf = (button: AppTitleRowButton) =>
  "menu" in button ? { ...button, menu: button.menu.map((group) => group.map(saidOfEntry)) } : withoutPress(button)
const actionsIn = (entry: AppTitleRowEntry) => ("menu" in entry ? entry.menu : [entry])

/**
 * The title and the buttons of an app's page. The app shows them on its window's top row: the page
 * says them (`penguin:title-row`), anew at each change, and hears what was pressed there. This part
 * does both, and draws the same row on the page for where the app has no such row: a dock, a phone, a
 * tab of its own, an older app. The app marks the page's root with `data-title-row` while its own row
 * stands, and the drawn one is away for that time. The tab asks for the row with `"titleRow": true`
 * beside its `src` in the manifest.
 *
 * `status` is a word or two beside the title ("Saved"), `back` the way back before it. `disabled`
 * holds the whole row while a dialog of the page's is open. On a narrow page the buttons go to a line
 * under the title. `headingLevel` is for an app that is shown inside another page: its title is then a
 * heading of that page, under the one it belongs to.
 */
function AppTitleRow({
  title,
  status = "",
  back,
  buttons = [],
  disabled = false,
  headingLevel = 1,
  className,
  ...props
}: Omit<React.ComponentProps<"header">, "title" | "children"> & {
  title: string
  status?: string
  back?: AppTitleRowAction
  buttons?: readonly AppTitleRowButton[]
  disabled?: boolean
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
}) {
  const Heading = `h${headingLevel}` as const
  const said = JSON.stringify({
    title,
    status,
    ...(back && { back: withoutPress(back) }),
    buttons: buttons.map(saidOf),
    disabled,
  })
  const actions = React.useRef(new Map<string, AppTitleRowAction>())
  React.useEffect(() => {
    const all = buttons.flatMap((button) => ("menu" in button ? button.menu.flat().flatMap(actionsIn) : [button]))
    actions.current = new Map((back ? [back, ...all] : all).map((action) => [action.id, action]))
  })
  React.useEffect(() => {
    if (window.parent === window) return
    window.parent.postMessage({ type: MESSAGE, row: JSON.parse(said) as unknown }, location.origin)
  }, [said])
  React.useEffect(() => {
    const hear = ({ source, origin, data }: MessageEvent) => {
      if (source !== window.parent || origin !== location.origin) return
      const { type, id } = (data ?? {}) as { type?: unknown; id?: unknown }
      if (type !== `${MESSAGE}-press`) return
      const action = actions.current.get(String(id))
      if (action && !action.disabled) action.onPress()
    }
    window.addEventListener("message", hear)
    return () => window.removeEventListener("message", hear)
  }, [])
  return (
    <header
      data-slot="app-title-row"
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2 sm:flex-nowrap [:root[data-title-row]_&]:hidden",
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-auto items-center gap-2">
        {back && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={back.label}
                  data-press={back.id}
                  disabled={disabled || back.disabled}
                  onClick={back.onPress}
                />
              }
            >
              <ArrowLeftIcon />
            </TooltipTrigger>
            <TooltipContent>{back.label}</TooltipContent>
          </Tooltip>
        )}
        <Heading className="min-w-0 truncate text-sm font-medium">{title}</Heading>
        {status !== "" && (
          <span role="status" className="min-w-0 truncate text-xs text-muted-foreground">
            {status}
          </span>
        )}
      </div>
      {buttons.length > 0 && (
        <div className="ms-auto flex max-w-full flex-wrap items-center gap-1 sm:shrink-0">
          {buttons.map((button) =>
            "menu" in button ? (
              <RowMenu key={button.id} button={button} disabled={disabled || button.disabled === true} />
            ) : (
              <RowButton key={button.id} button={button} disabled={disabled || button.disabled === true} />
            )
          )}
        </div>
      )}
    </header>
  )
}

function RowButton({
  button,
  disabled,
}: {
  button: Exclude<AppTitleRowButton, { menu: unknown }>
  disabled: boolean
}) {
  const Icon = button.icon && ICONS[button.icon]
  const shared = { size: "sm", disabled, onClick: button.onPress, "data-press": button.id } as const
  const content = (
    <>
      {Icon && <Icon />}
      {button.label}
    </>
  )
  const drawn =
    button.pressed === undefined ? (
      <Button variant={button.primary ? "default" : "outline"} {...shared}>
        {content}
      </Button>
    ) : (
      <Toggle variant="outline" pressed={button.pressed} {...shared}>
        {content}
      </Toggle>
    )
  if (!button.hint) return drawn
  return (
    <Tooltip>
      <TooltipTrigger render={drawn} />
      <TooltipContent>{button.hint}</TooltipContent>
    </Tooltip>
  )
}

function RowMenu({ button, disabled }: { button: Extract<AppTitleRowButton, { menu: unknown }>; disabled: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} render={<Button size="sm" variant="outline" data-press={button.id} />}>
        {button.label}
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {button.menu.map((group, index) => (
          <React.Fragment key={index}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              {group.map((entry) =>
                "menu" in entry ? (
                  <DropdownMenuSub key={entry.id}>
                    <DropdownMenuSubTrigger data-press={entry.id} disabled={entry.disabled}>
                      {entry.label}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {entry.menu.map(({ id, label, disabled: off, onPress }) => (
                        <DropdownMenuItem key={id} data-press={id} disabled={off} onClick={onPress}>
                          {label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ) : (
                  <DropdownMenuItem key={entry.id} data-press={entry.id} disabled={entry.disabled} onClick={entry.onPress}>
                    {entry.label}
                    {entry.shortcut && <DropdownMenuShortcut>{entry.shortcut}</DropdownMenuShortcut>}
                  </DropdownMenuItem>
                )
              )}
            </DropdownMenuGroup>
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { AppTitleRow }
export type { AppTitleRowAction, AppTitleRowButton, AppTitleRowEntry }

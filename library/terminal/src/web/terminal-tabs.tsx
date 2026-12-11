/**
 * The tab strip inside the terminal panel — the second tier under the dock's own tabs: one tab per
 * shell, each a terminal mark, its name and an always-visible ×, and a "+" at the strip's end.
 *
 * It is shaped like a browser's tab strip rather than like the dock's tabs right above it, so the
 * two tiers never read as one: it sits on the muted surface, and the shown tab takes the panel's
 * canvas below it and joins it. Tabs shrink to a minimum before the strip scrolls sideways. A
 * middle click closes a tab, as in every browser. The select button and the × are siblings, never
 * nested: a button inside a button is invalid and unclickable.
 *
 * Test ids: `terminal-tab` (with `data-tab-id` and `data-active`), `terminal-tab-close` and
 * `terminal-new-tab`.
 */
import { PlusIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export interface TerminalTab {
  /** The shell's id: the tab's `data-tab-id`, and what `onSelect` / `onClose` receive. */
  key: string;
  label: string;
  /** The hover hint: the shell's name and working directory, which the label does not show. */
  title: string;
}

export function TerminalTabs({
  tabs,
  active,
  onSelect,
  onClose,
  onNew,
  closeHint,
}: {
  tabs: readonly TerminalTab[];
  /** The shown tab's key; null while nothing is shown. */
  active: string | null;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onNew: () => void;
  /** The ×'s hint: what it does and its shortcut, which the glyph cannot say. */
  closeHint: string;
}) {
  return (
    <div className="flex shrink-0 items-end gap-1 bg-muted/60 px-1.5 pt-1.5">
      <div
        role="tablist"
        aria-label={S.terminal.tabsLabel}
        className="no-scrollbar flex min-w-0 items-end gap-1 overflow-x-auto"
      >
        {tabs.map((tab) => {
          const shown = tab.key === active;
          return (
            <div
              key={tab.key}
              data-testid="terminal-tab"
              data-tab-id={tab.key}
              data-active={shown}
              className={cn(
                "flex h-8 w-48 min-w-20 items-center gap-1 rounded-t-md pr-1 transition-colors",
                shown
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      role="tab"
                      aria-selected={shown}
                      onClick={() => onSelect(tab.key)}
                      onAuxClick={(event) => {
                        if (event.button === 1) onClose(tab.key);
                      }}
                      className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-t-md pl-2 pr-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    />
                  }
                >
                  <SquareTerminalIcon aria-hidden className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">{tab.label}</span>
                </TooltipTrigger>
                <TooltipContent>{tab.title}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${S.terminal.killShell}: ${tab.label}`}
                      data-testid="terminal-tab-close"
                      onClick={() => onClose(tab.key)}
                      className="size-5 text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <XIcon />
                </TooltipTrigger>
                <TooltipContent>{closeHint}</TooltipContent>
              </Tooltip>
            </div>
          );
        })}
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={S.terminal.newShell}
              data-testid="terminal-new-tab"
              onClick={onNew}
              className="mb-1 shrink-0 text-muted-foreground hover:text-foreground"
            />
          }
        >
          <PlusIcon />
        </TooltipTrigger>
        <TooltipContent>{S.terminal.newShell}</TooltipContent>
      </Tooltip>
    </div>
  );
}

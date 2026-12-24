/**
 * The Keyboard page: every rebindable command in its group, each row a recorder showing the current
 * chord. General is open; the other groups are folded under their name and count, and an address or
 * a search that names one of their rows opens them. Everything applies on the spot — the store
 * writes the browser mirror and the account's prefs — so there is no Save button: Undo changes, in
 * the bar over the page, puts back what this visit changed. The trailing action row only holds
 * "Reset all", which asks first however many shortcuts it would put back: it takes the user's own
 * setup, of earlier visits too. What a row has to say about its current state comes in two forms. A
 * conflict with another command names that command, so it is said in the line under the row's name,
 * in place of what the command does: the rows stay where they are under a pointer that has just
 * chosen the keys. A claim on the chord from outside the page (a browser tab never receives ⌘W; ⌘P
 * takes over the browser's Print; the desktop menu also carries ⌘R) is the same sentence on every
 * row it applies to, so it is one small mark after the command, the sentence in its tooltip and its
 * name, and the common one is said once over the list.
 */
import { useRef, useState, type ReactNode } from "react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { RotateCcwIcon } from "kubai-icons-react/line";
import { InfoIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import {
  COARSE_POINTER_QUERY,
  COMMAND_ICONS,
  S,
  currentHost,
  SHORTCUT_COMMANDS,
  SHORTCUT_GROUPS,
  isOverridden,
  useKeymap,
  type ShortcutCommand,
  type Chord,
} from "@prismshadow/penguin-web/internal";
import { findConflicts, type Conflict } from "./lib/shortcuts/conflicts";
import { useKeymapChanges, type KeymapChanges } from "./lib/shortcuts/keymap-changes";
import { longestWarnings, rowHint } from "./lib/shortcuts/row-hint";
import { SettingsFold } from "./pages/fold";
import { ShortcutRecorder } from "./shortcut-recorder";
import { SettingsActions } from "./settings-trail";
import {
  ConfirmDialog,
  IconAction,
  RowMedia,
  SettingsCard,
  sentences,
  type RowIcon,
} from "./settings-kit";

/** The lines a sentence takes, kept free of it: nothing here to see, to read out or to find. */
function Room({ of, className }: { of: string; className?: string }) {
  return (
    <ItemDescription
      aria-hidden
      data-room={of}
      className={cn("invisible line-clamp-none before:content-[attr(data-room)]", className)}
    />
  );
}

/** The mark of a claim from outside the page: the warning triangle when the chord is dead here. */
function ClaimGlyph({ attention }: { attention: boolean }) {
  return attention ? (
    <TriangleAlertIcon aria-hidden className="size-3.5 text-warning" />
  ) : (
    <InfoIcon aria-hidden className="size-3.5 text-muted-foreground" />
  );
}

/**
 * A card whose rows are all as tall as its tallest, where large text wraps one further. In a narrow
 * card (a phone's) each row is as tall as what it says: one with long keys has them on a line of
 * their own.
 */
const EVEN_ROWS =
  "@container/keys @md/keys:*:data-[slot=inset-group-content]:grid @md/keys:*:data-[slot=inset-group-content]:auto-rows-fr @md/keys:*:data-[slot=inset-group-content]:grid-cols-[minmax(0,1fr)]";

/**
 * One row of keys: its icon, what they do, and the keys at the end, beside it in a narrow card too
 * and under it in a card under 20rem, where the name would no longer fit beside them. In between,
 * keys that would break the name inside a word go to the line below, still at the row's end.
 * Every row keeps the room of a name and one line under it (two in a narrow card, where that line
 * wraps), so keys that stand beside are at one pitch down the page.
 */
function KeyRow({
  anchor,
  icon,
  children,
  keys,
  onTap,
}: {
  anchor: string;
  icon: RowIcon;
  children: ReactNode;
  keys: ReactNode;
  /**
   * A finger on the row, beside its own controls. There is no pointer to show that the keys are a
   * button, so the row does what they do.
   */
  onTap?: () => void;
}) {
  return (
    <Item
      size="sm"
      onClick={(event) => {
        const own = (event.target as Element).closest("button, [tabindex]");
        if (own !== null && event.currentTarget.contains(own)) return;
        if (window.matchMedia(COARSE_POINTER_QUERY).matches) onTap?.();
      }}
      data-settings-anchor={anchor}
      className="scroll-mt-6 data-highlight:ring-2 data-highlight:ring-ring data-highlight:ring-inset"
    >
      <RowMedia icon={icon} />
      <ItemContent className="min-w-min min-h-[calc(var(--text-sm)*1.375+var(--spacing)+var(--text-xs)*3)] @xs:justify-center @md:min-h-[calc(var(--text-sm)*1.375+var(--spacing)+var(--text-xs)*1.5)]">
        {children}
      </ItemContent>
      <ItemActions className="@xs:ms-auto @xs:max-w-full @xs:basis-auto @xs:justify-end">
        {keys}
      </ItemActions>
    </Item>
  );
}

function ShortcutRow({
  cmd,
  chord,
  conflicts,
  change,
}: {
  cmd: ShortcutCommand;
  chord: Chord | null;
  conflicts: readonly Conflict[];
  change: KeymapChanges;
}) {
  const hint = rowHint(cmd, chord, conflicts);
  const overridden = isOverridden(cmd.id);
  const recorder = useRef<HTMLButtonElement>(null);
  // The label's last word (a CJK label's last character) travels with the claim mark.
  const name = S.shortcuts.commands[cmd.id];
  const does = S.settingsPage.commandHints[cmd.id];
  const warned = hint !== null && hint.mark === undefined;
  const cut = name.lastIndexOf(" ") + 1 || name.length - 1;
  const head = name.slice(0, cut);
  const tail = name.slice(cut);
  return (
    <KeyRow
      anchor={`shortcut-${cmd.id}`}
      icon={COMMAND_ICONS[cmd.id]}
      onTap={() => {
        recorder.current?.focus();
        recorder.current?.click();
      }}
      keys={
        <>
          {overridden ? (
            <IconAction
              // Under the text the keys stay at the start, and it follows them.
              className="order-last @xs:order-none"
              label={`${S.shortcuts.resetRow}: ${name}`}
              onClick={() => {
                change.reset(cmd.id);
                // This button goes with the change: the focus stays in the row, on its keys.
                recorder.current?.focus();
              }}
            >
              <RotateCcwIcon />
            </IconAction>
          ) : (
            // Its place, where the keys stand beside the text: a changed key takes no width from it.
            // A narrow card has no width to keep free: there the button comes with the change.
            <span aria-hidden className="hidden size-7 shrink-0 @md:block" />
          )}
          <ShortcutRecorder
            ref={recorder}
            name={name}
            chord={chord}
            onCommit={(next) => change.set(cmd.id, next)}
          />
        </>
      }
    >
      <ItemTitle className="font-normal">
        {/* In its own element so a long command wraps on a phone instead of being cut. The mark
              is inside the same run, on one unbreakable piece with the last word (Chromium breaks
              before an inline-flex box even after a no-break space), so it follows the words on
              a wrapped line rather than the end of the label's box. */}
        <span className="min-w-0 break-keep wrap-break-word">
          {head}
          <span className="whitespace-nowrap">
            {tail}
            {"\u00A0"}
            {hint?.mark === undefined ? (
              // Its place, kept while there is none: a mark that comes with a key would wrap a name
              // that just fits its line, and move every row.
              <span aria-hidden className="inline-block size-3.5 align-[-0.125em]" />
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      role="img"
                      aria-label={hint.text}
                      tabIndex={0}
                      className="inline-flex rounded-sm align-[-0.125em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <ClaimGlyph attention={hint.tone === "attention"} />
                </TooltipTrigger>
                <TooltipContent>{hint.text}</TooltipContent>
              </Tooltip>
            )}
          </span>
        </span>
      </ItemTitle>
      {/* A warning stands in the place of what the command does. Both keep their lines whichever is
          shown, and in every row, so none moves under the pointer that has just set a key. A narrow
          card is a phone's, where the lines kept for a warning made each row twice as high: there
          the rows grow when one comes. */}
      <div className="grid *:col-start-1 *:row-start-1">
        {warned ? <Room of={does} /> : <ItemDescription>{does}</ItemDescription>}
        {longestWarnings().map((text) => (
          <Room key={text} of={text} className="hidden indent-4.5 @md:block" />
        ))}
        {warned && (
          <ItemDescription className="line-clamp-none">
            <TriangleAlertIcon
              aria-hidden
              className="me-1 inline size-3.5 align-[-0.1875em] text-warning"
            />
            {hint.text}
          </ItemDescription>
        )}
      </div>
    </KeyRow>
  );
}

export function KeyboardPage() {
  const keymap = useKeymap();
  const { change, changed, undo } = useKeymapChanges();
  const conflicts = findConflicts(keymap, SHORTCUT_COMMANDS);
  const overriddenCount = SHORTCUT_COMMANDS.filter((cmd) => isOverridden(cmd.id)).length;
  const [confirmReset, setConfirmReset] = useState(false);
  const groups = SHORTCUT_GROUPS.map((group) => ({
    group,
    commands: SHORTCUT_COMMANDS.filter((cmd) => cmd.group === group),
  })).filter(({ commands }) => commands.length > 0);
  // Said once, above the list, while some row carries the mark it explains.
  const sharedWithBrowser =
    currentHost() !== "desktop" &&
    SHORTCUT_COMMANDS.some((cmd) => {
      const chord = keymap.get(cmd.id) ?? null;
      return rowHint(cmd, chord, conflicts)?.mark === "browserCommon";
    });
  const rows = (commands: readonly ShortcutCommand[]) =>
    commands.map((cmd) => (
      <ShortcutRow
        key={cmd.id}
        cmd={cmd}
        chord={keymap.get(cmd.id) ?? null}
        conflicts={conflicts}
        change={change}
      />
    ));

  return (
    <div className="flex flex-col gap-6">
      <SettingsActions>
        <Button
          variant="ghost"
          size="sm"
          disabled={!changed}
          // Pressed, it turns itself off: the keyboard's place stays on it.
          focusableWhenDisabled
          onClick={undo}
        >
          <Undo2Icon />
          {S.settings.undoChanges}
        </Button>
      </SettingsActions>
      {groups.map(({ group, commands }) =>
        group === "general" ? (
          <SettingsCard
            key={group}
            className={EVEN_ROWS}
            title={S.shortcuts.groups[group]}
            // The legend for the browser's mark, over the first card while some row carries it.
            description={sentences(
              S.settings.shortcutsInfo,
              currentHost() !== "desktop" && S.settings.shortcutsBrowserInfo,
              sharedWithBrowser && S.shortcuts.browserCommonLegend,
            )}
          >
            {rows(commands)}
          </SettingsCard>
        ) : (
          <SettingsFold
            key={group}
            id={`keyboard-${group}`}
            title={S.shortcuts.groups[group]}
            // Folded, the rows would say it out of sight: only what one of them does say. Of keys
            // that the editor takes from a global command, the global one's row tells.
            holds={
              commands.some((cmd) => {
                const hint = rowHint(cmd, keymap.get(cmd.id) ?? null, conflicts);
                return hint !== null && hint.mark === undefined;
              })
                ? S.shortcuts.groupConflict(commands.length)
                : `${commands.length}`
            }
          >
            <SettingsCard className={EVEN_ROWS}>{rows(commands)}</SettingsCard>
          </SettingsFold>
        ),
      )}
      <SettingsCard>
        <KeyRow
          anchor="reset-shortcuts"
          icon={RotateCcwIcon}
          keys={
            <Button
              size="sm"
              variant="outline"
              disabled={overriddenCount === 0}
              // The question gives the focus back to it, when there is nothing left to reset.
              focusableWhenDisabled
              aria-label={S.shortcuts.resetAll}
              onClick={() => setConfirmReset(true)}
            >
              {S.common.reset}
            </Button>
          }
        >
          <ItemTitle className="font-normal">
            <span className="min-w-0">{S.shortcuts.resetAll}</span>
          </ItemTitle>
          <ItemDescription>{S.settingsPage.hints.resetShortcuts}</ItemDescription>
        </KeyRow>
      </SettingsCard>
      {confirmReset && (
        <ConfirmDialog
          open
          title={S.shortcuts.resetAll}
          onClose={() => setConfirmReset(false)}
          onConfirm={() => {
            change.resetAll();
            setConfirmReset(false);
          }}
          confirmLabel={S.shortcuts.resetAll}
          cancelLabel={S.common.cancel}
        >
          {S.shortcuts.resetAllBody(overriddenCount)}
        </ConfirmDialog>
      )}
    </div>
  );
}

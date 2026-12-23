/**
 * Shortcuts page of the System settings dialog: every rebindable command, grouped, each row a
 * recorder showing the current chord. Everything applies on the spot — the store writes the
 * browser mirror and the account's prefs — so there is no Save button; the trailing action row
 * only holds "Reset all", which asks first however many shortcuts it would put back: what it
 * undoes is the user's own setup, and nothing brings it back. Each group is a SettingsGroup whose
 * commands are kit Items: the command, then its reset and its recorder. What a row has to say
 * about its current state comes in two forms. A conflict with another command names that
 * command, so it is a line under the row. A claim on the chord from outside the page (a browser
 * tab never receives ⌘W; ⌘P takes over the browser's Print; the desktop menu also carries ⌘R) is
 * the same sentence on every row it applies to, so it is one small mark after the command, the
 * sentence in its tooltip and its name, and the common one is said once at the top of the page.
 */
import { useState, type ReactNode } from "react";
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
} from "@prismshadow/penguin-kit";
import { InfoIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import {
  S,
  currentHost,
  currentPlatform,
  SHORTCUT_COMMANDS,
  SHORTCUT_GROUPS,
  chordEquals,
  commandById,
  defaultChord,
  browserCommon,
  browserReserved,
  desktopReserved,
  isOverridden,
  resetAll,
  resetBinding,
  setBinding,
  useKeymap,
  type ShortcutCommand,
  type Chord,
  type CommandId,
} from "@prismshadow/penguin-web/internal";
import { conflictsOf, findConflicts, type Conflict } from "./lib/shortcuts/conflicts";
import { ShortcutRecorder } from "./shortcut-recorder";
import { ConfirmDialog, IconAction, SettingsCard, sentences } from "./settings-kit";

interface RowHint {
  text: string;
  tone?: "attention";
  /**
   * A claim from outside the page, the same sentence on every row it applies to: drawn as a mark
   * after the command instead of a line under it.
   */
  mark?: "browserCommon" | "reserved";
}

/**
 * The one line under a row, in priority order: a conflict (the row may not fire), then a chord a
 * browser keeps for itself (dead in every browser tab), then one the host also uses (the binding
 * takes that function over). A conflict shows only from the side that loses: both rows of a
 * same-scope clash, but only the global row of a shadowed one — the focus-scoped command wins
 * there. Browser bindings name the browser's own commands. The desktop app names its native menu
 * shortcuts.
 */
function rowHint(
  cmd: ShortcutCommand,
  chord: Chord | null,
  conflicts: readonly Conflict[],
): RowHint | null {
  const mine = conflictsOf(cmd.id, conflicts);
  const other = (c: Conflict): CommandId => (c.a === cmd.id ? c.b : c.a);
  const same = mine.find((c) => c.kind === "same-scope");
  if (same !== undefined) {
    return { text: S.shortcuts.conflictSame(S.shortcuts.commands[other(same)]), tone: "attention" };
  }
  const shadowed = mine.find((c) => c.kind === "shadowed" && cmd.scope === "global");
  if (shadowed !== undefined) {
    const winner = commandById(other(shadowed));
    const surface = winner.scope === "global" ? "" : S.shortcuts.scopes[winner.scope];
    return {
      text: S.shortcuts.conflictShadowed(S.shortcuts.commands[winner.id], surface),
      tone: "attention",
    };
  }
  if (chord === null) return null;
  const platform = currentPlatform();
  if (currentHost() === "desktop") {
    // A default that shares a menu's key does so on purpose: the menu was made for it.
    const own = defaultChord(cmd, platform, "desktop");
    if (own !== null && chordEquals(own, chord)) return null;
    return desktopReserved(chord, platform) === "menu" && !cmd.sharesKey
      ? { text: S.shortcuts.desktopMenuReserved, mark: "reserved" }
      : null;
  }
  if (browserReserved(chord, platform)) {
    return { text: S.shortcuts.browserReserved, tone: "attention", mark: "reserved" };
  }
  return browserCommon(chord, platform) && !cmd.sharesKey
    ? { text: S.shortcuts.browserCommon, mark: "browserCommon" }
    : null;
}

/** The mark of a claim from outside the page: the warning triangle when the chord is dead here. */
function ClaimGlyph({ attention }: { attention: boolean }) {
  return attention ? (
    <TriangleAlertIcon aria-hidden className="size-3.5 text-warning" />
  ) : (
    <InfoIcon aria-hidden className="size-3.5 text-muted-foreground" />
  );
}

/** A card whose rows are all as tall as its tallest, where large text wraps one further. */
const EVEN_ROWS =
  "*:data-[slot=inset-group-content]:grid *:data-[slot=inset-group-content]:auto-rows-fr *:data-[slot=inset-group-content]:grid-cols-[minmax(0,1fr)]";

/**
 * One row of keys: what they do, and the keys at the end, beside it in a narrow card too. Every
 * row keeps the room of a name and one line under it (two in a narrow card, where that line
 * wraps), whether it has that line or not, so the keys stand at one pitch down the page.
 */
function KeyRow({
  anchor,
  children,
  keys,
}: {
  anchor: string;
  children: ReactNode;
  keys: ReactNode;
}) {
  return (
    <Item
      size="sm"
      data-settings-anchor={anchor}
      className="scroll-mt-6 data-highlight:ring-2 data-highlight:ring-ring data-highlight:ring-inset"
    >
      <ItemContent className="min-h-[calc(var(--text-sm)*1.375+var(--spacing)+var(--text-xs)*1.5)] justify-center @max-md:min-h-[calc(var(--text-sm)*1.375+var(--spacing)+var(--text-xs)*3)]">
        {children}
      </ItemContent>
      <ItemActions className="@max-md:basis-auto @max-md:justify-end">{keys}</ItemActions>
    </Item>
  );
}

function ShortcutRow({
  cmd,
  chord,
  conflicts,
}: {
  cmd: ShortcutCommand;
  chord: Chord | null;
  conflicts: readonly Conflict[];
}) {
  const hint = rowHint(cmd, chord, conflicts);
  const overridden = isOverridden(cmd.id);
  // The label's last word (a CJK label's last character) travels with the claim mark.
  const name = S.shortcuts.commands[cmd.id];
  const cut = name.lastIndexOf(" ") + 1 || name.length - 1;
  const head = name.slice(0, cut);
  const tail = name.slice(cut);
  return (
    <KeyRow
      anchor={`shortcut-${cmd.id}`}
      keys={
        <>
          {overridden && (
            <IconAction
              label={`${S.shortcuts.resetRow}: ${S.shortcuts.commands[cmd.id]}`}
              onClick={() => resetBinding(cmd.id)}
            >
              <RotateCcwIcon />
            </IconAction>
          )}
          <ShortcutRecorder chord={chord} onCommit={(next) => setBinding(cmd.id, next)} />
        </>
      }
    >
      <ItemTitle className="font-normal">
        {/* In its own element so a long command wraps on a phone instead of being cut. The mark
              is inside the same run, on one unbreakable piece with the last word (Chromium breaks
              before an inline-flex box even after a no-break space), so it follows the words on
              a wrapped line rather than the end of the label's box. */}
        <span className="min-w-0">
          {hint?.mark === undefined ? (
            name
          ) : (
            <>
              {head}
              <span className="whitespace-nowrap">
                {tail}
                {"\u00A0"}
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
              </span>
            </>
          )}
        </span>
      </ItemTitle>
      {/* What the command does, where its name alone does not say. */}
      {S.settingsPage.commandHints[cmd.id] !== undefined && (
        <ItemDescription>{S.settingsPage.commandHints[cmd.id]}</ItemDescription>
      )}
      {/* A conflict names the other command, so it is said in full under the row. */}
      {hint !== null && hint.mark === undefined && (
        <ItemDescription className="flex items-start gap-1.5">
          {hint.tone === "attention" && (
            <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          )}
          <span>{hint.text}</span>
        </ItemDescription>
      )}
    </KeyRow>
  );
}

export function KeyboardPage() {
  const keymap = useKeymap();
  const conflicts = findConflicts(keymap, SHORTCUT_COMMANDS);
  const overriddenCount = SHORTCUT_COMMANDS.filter((cmd) => isOverridden(cmd.id)).length;
  const [confirmReset, setConfirmReset] = useState(false);
  const groups = SHORTCUT_GROUPS.map((group) => ({
    group,
    commands: SHORTCUT_COMMANDS.filter((cmd) => cmd.group === group && !cmd.unlisted),
  })).filter(({ commands }) => commands.length > 0);
  // Said once, above the list, while some row carries the mark it explains.
  const sharedWithBrowser =
    currentHost() !== "desktop" &&
    SHORTCUT_COMMANDS.some((cmd) => {
      const chord = keymap.get(cmd.id) ?? null;
      return rowHint(cmd, chord, conflicts)?.mark === "browserCommon";
    });

  return (
    <>
      {groups.map(({ group, commands }, i) => (
        <SettingsCard
          key={group}
          className={EVEN_ROWS}
          title={S.shortcuts.groups[group]}
          // The legend for the browser's mark, over the first card while some row carries it.
          description={
            i === 0
              ? sentences(
                  S.settings.shortcutsInfo,
                  sharedWithBrowser && S.shortcuts.browserCommonLegend,
                )
              : undefined
          }
        >
          {commands.map((cmd) => (
            <ShortcutRow
              key={cmd.id}
              cmd={cmd}
              chord={keymap.get(cmd.id) ?? null}
              conflicts={conflicts}
            />
          ))}
        </SettingsCard>
      ))}
      <SettingsCard>
        <KeyRow
          anchor="reset-shortcuts"
          keys={
            <Button
              size="sm"
              variant="outline"
              disabled={overriddenCount === 0}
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
            resetAll();
            setConfirmReset(false);
          }}
          confirmLabel={S.shortcuts.resetAll}
          cancelLabel={S.common.cancel}
        >
          {S.shortcuts.resetAllBody(overriddenCount)}
        </ConfirmDialog>
      )}
    </>
  );
}

/**
 * Shortcuts page of the System settings dialog: every rebindable command, grouped, each row a
 * recorder showing the current chord. Everything applies on the spot — the store writes the
 * browser mirror and the account's prefs — so there is no Save button; the trailing action row
 * only holds "Reset all", which asks first however many shortcuts it would put back: what it
 * undoes is the user's own setup, and nothing brings it back. Each group is a titled run of the
 * settings rows every other page uses (`SettingsGroup`, `PrefRow`), so the page keeps their
 * pitch. A row's hint is a fact about its current state, kept on screen: a conflict with another
 * command first, then a claim on the chord from outside the page (a browser tab never receives
 * ⌘W; ⌘P takes over the browser's Print; the desktop menu also carries ⌘R).
 */
import { useState } from "react";
import { RotateCcwIcon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  ICON_SIZE,
  IconButton,
  PrefRow,
  SettingsGroup,
  SettingsSection,
} from "@prismshadow/penguin-ui/primitives";
import {
  S,
  currentHost,
  currentPlatform,
  SHORTCUT_COMMANDS,
  SHORTCUT_GROUPS,
  commandById,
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

interface RowHint {
  text: string;
  tone?: "attention";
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
    return desktopReserved(chord, platform) === "menu"
      ? { text: S.shortcuts.desktopMenuReserved }
      : null;
  }
  if (browserReserved(chord, platform)) {
    return { text: S.shortcuts.browserReserved, tone: "attention" };
  }
  return browserCommon(chord, platform) ? { text: S.shortcuts.browserCommon } : null;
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
  // The row draws a hint in the muted ink; a conflict or a chord the browser keeps says so in
  // the attention tone instead.
  const hintNode =
    hint === null ? undefined : hint.tone === "attention" ? (
      <span className="text-tone-attention-fg">{hint.text}</span>
    ) : (
      hint.text
    );
  return (
    <PrefRow label={S.shortcuts.commands[cmd.id]} hint={hintNode}>
      <div className="flex items-center gap-1.5">
        {overridden && (
          <IconButton
            variant="ghost"
            size="sm"
            label={`${S.shortcuts.resetRow}: ${S.shortcuts.commands[cmd.id]}`}
            title={S.shortcuts.resetRow}
            onClick={() => resetBinding(cmd.id)}
          >
            <RotateCcwIcon size={ICON_SIZE.iconButton} />
          </IconButton>
        )}
        <ShortcutRecorder chord={chord} onCommit={(next) => setBinding(cmd.id, next)} />
      </div>
    </PrefRow>
  );
}

export function ShortcutsSection() {
  const keymap = useKeymap();
  const conflicts = findConflicts(keymap, SHORTCUT_COMMANDS);
  const overriddenCount = SHORTCUT_COMMANDS.filter((cmd) => isOverridden(cmd.id)).length;
  const [confirmReset, setConfirmReset] = useState(false);
  const groups = SHORTCUT_GROUPS.map((group) => ({
    group,
    commands: SHORTCUT_COMMANDS.filter((cmd) => cmd.group === group),
  })).filter(({ commands }) => commands.length > 0);

  return (
    <SettingsSection
      actions={
        <Button size="sm" disabled={overriddenCount === 0} onClick={() => setConfirmReset(true)}>
          {S.shortcuts.resetAll}
        </Button>
      }
    >
      <div className="space-y-6">
        {groups.map(({ group, commands }) => (
          <SettingsGroup key={group} title={S.shortcuts.groups[group]}>
            {commands.map((cmd) => (
              <ShortcutRow
                key={cmd.id}
                cmd={cmd}
                chord={keymap.get(cmd.id) ?? null}
                conflicts={conflicts}
              />
            ))}
          </SettingsGroup>
        ))}
      </div>
      {confirmReset && (
        <AlertDialog open onClose={() => setConfirmReset(false)}>
          <AlertDialogContent title={S.shortcuts.resetAll}>
            <AlertDialogBody>{S.shortcuts.resetAllBody(overriddenCount)}</AlertDialogBody>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setConfirmReset(false)}>
                {S.common.cancel}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  resetAll();
                  setConfirmReset(false);
                }}
              >
                {S.shortcuts.resetAll}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </SettingsSection>
  );
}

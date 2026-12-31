/**
 * A keyboard chord drawn as its keys, a square for each (`⇧` `⌘` `P`, `Ctrl` `Shift` `P`). The
 * platform and the keyboard layout are the app's to know, so this names the keys and the kit's `Kbd`
 * draws them.
 */
import { Kbd, KbdGroup } from "@prismshadow/penguin-kit";
import { chordKeys, formatChord } from "../../lib/shortcuts/format";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { keyboardLayout } from "../../lib/shortcuts/store";
import type { Chord, CommandId } from "../../lib/shortcuts/types";
import { useDisplayedBinding } from "../../lib/shortcuts/use-keymap";

/** `chord` without a code: the modifiers held so far. */
export function ChordKbd({ chord, className = "" }: { chord: Chord; className?: string }) {
  const platform = currentPlatform();
  const layout = keyboardLayout() ?? undefined;
  return (
    // One shortcut to a screen reader, not a list of signs.
    <KbdGroup role="img" aria-label={formatChord(chord, platform, layout)} className={className}>
      {chordKeys(chord, platform, layout).map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}

/**
 * The chord bound to a command, as keycaps, for a control's tooltip beside its name (the kit's
 * keyboard-shortcuts pattern: the shortcut shows beside its action); nothing while it is unbound.
 */
export function CommandKbd({ id, className = "" }: { id: CommandId; className?: string }) {
  const chord = useDisplayedBinding(id);
  return chord === null ? null : <ChordKbd chord={chord} className={className} />;
}

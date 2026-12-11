/**
 * A keyboard chord drawn the way the platform writes it: one glyph run on macOS (`⌘W`), one key
 * per token joined by `+` elsewhere (`Ctrl+W`). The platform and the keyboard layout are the
 * app's to know, so this formats the chord and the kit's `Kbd` draws each key.
 */
import { Fragment } from "react";
import { Kbd, KbdGroup } from "@prismshadow/penguin-kit";
import { formatChord } from "../../lib/shortcuts/format";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { keyboardLayout } from "../../lib/shortcuts/store";
import type { Chord } from "../../lib/shortcuts/types";

/** The chord's keys as `Kbd` takes them: one glyph run on macOS, one key per `+` token elsewhere. */
export function chordKeys(chord: Chord): string[] {
  const platform = currentPlatform();
  const label = formatChord(chord, platform, keyboardLayout() ?? undefined);
  return platform === "mac" ? [label] : label.split("+");
}

export function ChordKbd({ chord, className = "" }: { chord: Chord; className?: string }) {
  const keys = chordKeys(chord);
  return (
    <KbdGroup className={className}>
      {keys.map((key, i) => (
        <Fragment key={`${i}-${key}`}>
          {i > 0 && <span aria-hidden>+</span>}
          <Kbd>{key}</Kbd>
        </Fragment>
      ))}
    </KbdGroup>
  );
}

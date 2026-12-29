/** The palette's foot: the filter tabs, and the keys that act on them and on the lit row. */
import { memo, useContext, useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Kbd, Toggle, useScrollFade } from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import type { Chord } from "../../lib/shortcuts/types";
import { afterPaint } from "../../lib/palette/frames";
import type { PaletteTab } from "../../lib/palette/palette-types";
import { ChordKbd } from "../ui/chord-kbd";
import { FOOT_BOX, PanelNowContext } from "./palette-shared";

export function PaletteFoot({
  tabs,
  wide,
  waits,
  idle,
}: {
  tabs: readonly PaletteTab[];
  wide: boolean;
  /** No rows for the arrows and Enter. */
  idle: boolean;
  /** The panel is still opening: the tabs come in a frame of their own, after the sources. */
  waits: boolean;
}) {
  const [here, setHere] = useState(false);
  useLayoutEffect(() => {
    if (waits) return;
    return afterPaint(() => flushSync(() => setHere(true)));
  }, [waits]);
  return here ? <PaletteTabs tabs={tabs} wide={wide} idle={idle} /> : <div className={FOOT_BOX} />;
}

function PaletteTabs({
  tabs,
  wide,
  idle,
}: {
  tabs: readonly PaletteTab[];
  wide: boolean;
  idle: boolean;
}) {
  const { tab, onTab } = useContext(PanelNowContext);
  const strip = useScrollFade<HTMLDivElement>("x");
  // On a phone the strip is wider than the panel: the tab switched to comes into sight, with a
  // part of the next one, so the strip still says that it goes on.
  useEffect(() => {
    const box = wide ? null : strip.current;
    const pressed = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !pressed || box.scrollWidth <= box.clientWidth) return;
    const beside = box.clientWidth / 5;
    const { offsetLeft: start, offsetWidth: width } = pressed;
    const least = start + width + beside - box.clientWidth;
    const most = start - beside;
    if (box.scrollLeft < least || box.scrollLeft > most) {
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({
        left: Math.min(most, Math.max(least, box.scrollLeft)),
        behavior: still ? "auto" : "smooth",
      });
    }
  }, [tab, strip, wide]);
  return (
    <div data-palette-foot="" className={FOOT_BOX}>
      <div ref={strip} className="relative no-scrollbar min-w-0 scroll-fade-x overflow-x-auto">
        {/* Plain toggles, not a Base UI group: the caret stays in the field, so the strip needs
            no roving focus of its own, and the panel opens many times a day. */}
        <div role="group" aria-label={S.commandPalette.tabsLabel} className="flex gap-1">
          {tabs.map((t) => (
            <TabButton key={t} tab={t} pressed={t === tab} onTab={onTab} />
          ))}
        </div>
      </div>
      <FootHints tabs={tabs.length > 1} idle={idle} />
    </div>
  );
}

const TabButton = memo(function TabButton({
  tab,
  pressed,
  onTab,
}: {
  tab: PaletteTab;
  pressed: boolean;
  onTab: (tab: PaletteTab) => void;
}) {
  return (
    <Toggle
      size="sm"
      touch
      tabIndex={-1}
      pressed={pressed}
      data-palette-tab=""
      className="shrink-0 font-normal text-muted-foreground aria-pressed:text-foreground"
      onPressedChange={() => onTab(tab)}
    >
      {S.commandPalette.tabs[tab]}
    </Toggle>
  );
});

const ENTER: Chord = { code: "Enter", mod: false, ctrl: false, alt: false, shift: false };
const MOD_ENTER: Chord = { ...ENTER, mod: true };

/**
 * Every key that works now: the tabs' own beside them, Enter and the arrows at the right edge, and
 * left of those "⌘↩ <second action>" while the lit row has one. The panel shows, hides and
 * names that one as the highlight moves; nothing renders here for it, and nothing else moves.
 */
const FootHints = memo(function FootHints({ tabs, idle }: { tabs: boolean; idle: boolean }) {
  // Without rows the keys for them go, and no other hint moves.
  const forRows = idle ? "invisible" : "";
  return (
    <div
      data-palette-hints=""
      className="@container hidden h-6 min-w-0 flex-1 basis-0 text-xs whitespace-nowrap text-muted-foreground sm:block"
      aria-hidden
    >
      {/* It takes the room the tabs leave, one line high and filled from the right. Words too long
          for that room go to a second line, out of sight: a hint is whole or not there, and a tab
          is never cut for one. */}
      <div className="flex h-6 flex-row-reverse flex-wrap content-start gap-x-3 overflow-hidden">
        {/* A line never wraps its first item: this one, which takes no room, lets Enter go too. */}
        <span className="-ml-3 h-6 w-0" />
        <span className={`flex h-6 items-center gap-1 ${forRows}`}>
          <ChordKbd chord={ENTER} />
          <span>{S.commandPalette.keyOpen}</span>
        </span>
        {/* The keys everyone knows make room first for the one they may not. */}
        <span className={`hidden h-6 items-center gap-1 @xs:flex ${forRows}`}>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          <span>{S.commandPalette.keySelect}</span>
        </span>
        <span className="flex h-6 items-center gap-1" data-palette-secondary="" hidden>
          <ChordKbd chord={MOD_ENTER} />
          <span data-palette-secondary-label="" />
        </span>
        {tabs && (
          <span className="mr-auto flex h-6 items-center gap-1">
            <Kbd>Tab</Kbd>
            <span>{S.commandPalette.keyTabs}</span>
          </span>
        )}
      </div>
    </div>
  );
});

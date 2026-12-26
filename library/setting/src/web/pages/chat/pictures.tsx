/** What the page draws small: the three displays, and the key that sends as key caps. */
import { memo } from "react";
import { Kbd, KbdGroup, cn } from "@prismshadow/penguin-kit";
import {
  currentPlatform,
  type SendShortcut,
  type useTheme,
} from "@prismshadow/penguin-web/internal";

export type Process = ReturnType<typeof useTheme>["activityDisplayMode"];

const mod = () => (currentPlatform() === "mac" ? "⌘" : "Ctrl");

/** The key that sends, as key caps. */
export function SendKeys({ value }: { value: SendShortcut }) {
  return (
    <KbdGroup>
      {value === "mod-enter" && <Kbd>{mod()}</Kbd>}
      <Kbd>Enter</Kbd>
    </KbdGroup>
  );
}

/** One run in each display: the line it is at, its steps, or its steps with what they hold. */
export const ProcessPicture = memo(function ProcessPicture({ value }: { value: Process }) {
  // ui-allow hand-box: a line of text drawn small
  const line = "h-1 rounded-full bg-foreground/30";
  const step = (width: string) => (
    <span className="flex items-center gap-1.5">
      {/* ui-allow hand-box: a step's icon drawn small */}
      <span className="size-1.5 shrink-0 rounded-full bg-foreground/30" />
      <span className={cn(line, width)} />
    </span>
  );
  // ui-allow hand-box: what a step holds, drawn small
  const held = <span className="ms-3 h-3.5 rounded-sm bg-foreground/8" />;
  return (
    // ui-allow hand-size: a part of the picture, which is as wide as its column
    <span className="flex size-full flex-col justify-center gap-1.5 px-[16%]">
      {step("w-3/5")}
      {value !== "compact" && (
        <span className="ms-3 flex flex-col gap-1.5">
          {step("w-4/5")}
          {value === "expanded" && held}
          {step("w-1/2")}
          {value === "expanded" ? held : step("w-2/3")}
        </span>
      )}
    </span>
  );
});

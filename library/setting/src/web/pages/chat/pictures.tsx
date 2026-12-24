/** The small pictures the page's choices are made by. */
import { Kbd, KbdGroup, cn } from "@prismshadow/penguin-kit";
import {
  currentPlatform,
  type SendShortcut,
  type useTheme,
} from "@prismshadow/penguin-web/internal";
import { T } from "./strings";

export type Process = ReturnType<typeof useTheme>["activityDisplayMode"];

/** A combination as key caps. */
function Keys({ keys }: { keys: readonly string[] }) {
  return (
    <KbdGroup>
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}

const mod = () => (currentPlatform() === "mac" ? "⌘" : "Ctrl");
const shift = () => (currentPlatform() === "mac" ? "⇧" : "Shift");

export function SendKeys({ value }: { value: SendShortcut }) {
  return <Keys keys={value === "enter" ? ["Enter"] : [mod(), "Enter"]} />;
}

/** What each of the two keys does under one choice. */
export function SendPicture({ value }: { value: SendShortcut }) {
  return (
    <span className="grid size-full grid-cols-[auto_auto] content-center items-center justify-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
      <span className="justify-self-end">
        <SendKeys value={value} />
      </span>
      <span className="text-start">{T.send}</span>
      <span className="justify-self-end">
        <Keys keys={value === "enter" ? [shift(), "Enter"] : ["Enter"]} />
      </span>
      <span className="text-start">{T.newline}</span>
    </span>
  );
}

/** One run in each display: the line it is at, its steps, or its steps with what they hold. */
export function ProcessPicture({ value }: { value: Process }) {
  const line = "h-1 rounded-full bg-foreground/30";
  const step = (width: string) => (
    <span className="flex items-center gap-1.5">
      <span className="size-1.5 shrink-0 rounded-full bg-foreground/30" />
      <span className={cn(line, width)} />
    </span>
  );
  const held = <span className="ms-3 h-3.5 rounded-sm bg-foreground/8" />;
  return (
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
}

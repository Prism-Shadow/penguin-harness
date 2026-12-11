/**
 * The touch key bar: the keys a phone's soft keyboard does not have.
 *
 * Without it a terminal on a phone is read-only in practice — no Esc, no Tab completion, no
 * ↑ for the last command, and no Ctrl, so not even Ctrl+C. It renders only under
 * `(pointer: coarse)`; a device with a real keyboard already has every key on it.
 *
 * Two things make it behave like a keyboard rather than like buttons:
 *
 * - **Presses never move focus.** Every cap cancels its own `mousedown` — the event that
 *   moves focus, for a tap as much as for a click — so xterm's textarea keeps it and the
 *   soft keyboard does not slide away on the first tap of Esc. It has to be `mousedown` and
 *   not `pointerdown`: cancelling a touch `pointerdown` suppresses the compatibility events
 *   that follow it, and the cap's own `click` is one of them.
 * - **Ctrl and Alt are sticky, one shot.** A phone cannot hold a modifier down, so a tap
 *   arms it and the next character typed on the soft keyboard consumes it (the composition
 *   happens on the data path in terminal-view.tsx). Tapping again disarms.
 */
import type { ReactNode } from "react";
import { Button, Toggle } from "@prismshadow/penguin-kit";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ClipboardPasteIcon,
  KeyboardIcon,
  KeyboardOffIcon,
} from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { arrowSequence, type ArrowKey, type TerminalModifiers } from "./terminal-keys";

type KeySequence =
  string | ((applicationCursorKeys: boolean, modifiers: TerminalModifiers) => string);

/** What the bar needs from the live terminal; null while none is attached. */
export interface TerminalControl {
  /** Writes into the shell's input stream — the bar's keys never reach xterm's key handler. */
  send(data: KeySequence): void;
  paste(): void;
  focus(): void;
  blur(): void;
}

const ARROW_ICON: Record<ArrowKey, ReactNode> = {
  left: <ArrowLeftIcon />,
  up: <ArrowUpIcon />,
  down: <ArrowDownIcon />,
  right: <ArrowRightIcon />,
};

export interface TerminalKeyBarProps {
  control: React.RefObject<TerminalControl | null>;
  modifiers: TerminalModifiers;
  onModifiers: (mods: TerminalModifiers) => void;
  /** Whether xterm currently holds focus — decides which way the keyboard cap points. */
  focused: boolean;
}

/**
 * The caps SHARE the width the way a keyboard row does, rather than each taking what its label
 * needs: the whole set has to be on screen at once, because a cap that must be scrolled into view
 * is one nobody finds. `min-w-8` is the floor a finger still hits, and it is what makes the row
 * overflow (and scroll) on the narrowest phones instead of squeezing the caps down to slivers.
 */
const capShape = "min-w-8 flex-1 basis-0 px-1 text-xs";

/** Keeps focus (and the soft keyboard) on the terminal — see the file header. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

export function TerminalKeyBar({ control, modifiers, onModifiers, focused }: TerminalKeyBarProps) {
  const send = (data: KeySequence): void => control.current?.send(data);

  const cap = (props: {
    testId: string;
    label: string;
    onPress: () => void;
    children: ReactNode;
  }) => (
    <Button
      key={props.testId}
      type="button"
      variant="outline"
      size="lg"
      data-testid={props.testId}
      aria-label={props.label}
      onMouseDown={keepFocus}
      onClick={props.onPress}
      className={capShape}
    >
      {props.children}
    </Button>
  );

  /** A sticky modifier: a toggle, pressed while it waits for the character that consumes it. */
  const modifier = (props: {
    testId: string;
    label: string;
    pressed: boolean;
    onPressedChange: (pressed: boolean) => void;
    children: ReactNode;
  }) => (
    <Toggle
      key={props.testId}
      variant="outline"
      size="lg"
      data-testid={props.testId}
      aria-label={props.label}
      pressed={props.pressed}
      onPressedChange={props.onPressedChange}
      onMouseDown={keepFocus}
      className={capShape}
    >
      {props.children}
    </Toggle>
  );

  const arrow = (key: ArrowKey) =>
    cap({
      testId: `terminal-key-${key}`,
      label: S.terminal.touchKeys[key],
      onPress: () => send((mode, armed) => arrowSequence(key, armed, mode)),
      children: ARROW_ICON[key],
    });

  return (
    <div
      role="toolbar"
      aria-label={S.terminal.touchKeys.label}
      data-testid="terminal-key-bar"
      className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-t pt-1"
    >
      {cap({
        testId: "terminal-key-esc",
        label: S.terminal.touchKeys.esc,
        onPress: () => send("\x1b"),
        children: "Esc",
      })}
      {cap({
        testId: "terminal-key-tab",
        label: S.terminal.touchKeys.tab,
        onPress: () => send("\t"),
        children: "Tab",
      })}
      {modifier({
        testId: "terminal-key-ctrl",
        label: S.terminal.touchKeys.ctrl,
        pressed: modifiers.ctrl,
        onPressedChange: (ctrl) => onModifiers({ ...modifiers, ctrl }),
        children: "Ctrl",
      })}
      {arrow("left")}
      {arrow("up")}
      {arrow("down")}
      {arrow("right")}
      {cap({
        testId: "terminal-key-interrupt",
        label: S.terminal.touchKeys.interrupt,
        // Its own cap rather than two taps through Ctrl: interrupting a runaway command is
        // the one key a user reaches for with the soft keyboard already dismissed.
        onPress: () => send("\x03"),
        children: "^C",
      })}
      {cap({
        testId: "terminal-key-paste",
        label: S.terminal.touchKeys.paste,
        onPress: () => control.current?.paste(),
        children: <ClipboardPasteIcon />,
      })}
      {cap({
        testId: "terminal-key-keyboard",
        label: focused ? S.terminal.touchKeys.hideKeyboard : S.terminal.touchKeys.showKeyboard,
        onPress: () => (focused ? control.current?.blur() : control.current?.focus()),
        children: focused ? <KeyboardOffIcon /> : <KeyboardIcon />,
      })}
      {/* Last on purpose, away from its sibling Ctrl: eleven caps are a hair wider than a
          phone, and this is the one to leave under the fold. Alt on a phone is Alt+. and
          word motion — worth a swipe, not worth a slot ahead of interrupting a command. */}
      {modifier({
        testId: "terminal-key-alt",
        label: S.terminal.touchKeys.alt,
        pressed: modifiers.alt,
        onPressedChange: (alt) => onModifiers({ ...modifiers, alt }),
        children: "Alt",
      })}
    </div>
  );
}

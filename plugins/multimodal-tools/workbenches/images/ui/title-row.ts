/**
 * What this page has on the top row of the app's window in place of its own header: said anew at
 * each change, and what was pressed there comes back. Where there is no such row (a dock, a phone,
 * a tab of its own, an older app) nobody answers and the header stays: style.css puts it away only
 * while the app marks this page with data-title-row.
 */
import { useEffect, useRef } from "react";

export interface TitleRowButton {
  id: string;
  label: string;
  icon?: "panel";
  pressed?: boolean;
  onPress: () => void;
}

export function useTitleRow(title: string, buttons: readonly TitleRowButton[]) {
  const said = JSON.stringify({
    title,
    buttons: buttons.map(({ onPress: _, ...button }) => button),
    disabled: false,
  });
  const now = useRef(buttons);
  useEffect(() => {
    now.current = buttons;
  });
  useEffect(() => {
    window.parent.postMessage(
      { type: "penguin:title-row", row: JSON.parse(said) as unknown },
      location.origin,
    );
  }, [said]);
  useEffect(() => {
    const press = ({ source, origin, data }: MessageEvent) => {
      if (source !== window.parent || origin !== location.origin) return;
      const { type, id } = (data ?? {}) as { type?: unknown; id?: unknown };
      if (type === "penguin:title-row-press") now.current.find((b) => b.id === id)?.onPress();
    };
    window.addEventListener("message", press);
    return () => window.removeEventListener("message", press);
  }, []);
}

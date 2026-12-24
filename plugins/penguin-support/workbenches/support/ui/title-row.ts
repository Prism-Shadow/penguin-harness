// What this page has on the top row of the app's window in place of its own header: its title, the
// way back and its buttons. Where there is no such row (a dock, a phone, a tab of its own, an older
// app) nobody answers and the header stays: style.css puts it away only while the app marks this
// page with data-title-row.
import { useEffect, useRef } from "react";

export interface Pressable {
  id: string;
  label: string;
  disabled?: boolean;
  primary?: boolean;
  press: () => void;
}
export interface Row {
  title: string;
  status?: string;
  back?: Pressable;
  buttons: Pressable[];
}

const said = ({ press: _, ...rest }: Pressable) => rest;

export function useTitleRow({ title, status, back, buttons }: Row): void {
  const pressables = useRef<Pressable[]>([]);
  pressables.current = back ? [back, ...buttons] : buttons;
  const row = JSON.stringify({
    title,
    status,
    back: back && said(back),
    buttons: buttons.map(said),
  });
  useEffect(() => {
    parent.postMessage({ type: "penguin:title-row", row: JSON.parse(row) }, location.origin);
  }, [row]);
  useEffect(() => {
    const pressed = ({ source, origin, data }: MessageEvent) => {
      if (source !== parent || origin !== location.origin) return;
      if (data?.type !== "penguin:title-row-press") return;
      pressables.current.find(({ id }) => id === data.id)?.press();
    };
    addEventListener("message", pressed);
    return () => removeEventListener("message", pressed);
  }, []);
}

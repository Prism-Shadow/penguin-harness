/**
 * The terminal's two screens while the app is still on penguin-ui: the kit reads its dark colours
 * from a `dark` class around its outermost box, so a dark terminal in a light app needs one more.
 * The gutter is the one the kit's dock gives its panels.
 */
import type { ComponentProps, CSSProperties } from "react";
import { useTerminalChrome } from "./terminal-appearance";
import { TerminalPage } from "./terminal-page";
import { TerminalPanel } from "./terminal-panel";

const GUTTER = { "--dock-gutter": "0.75rem" } as CSSProperties;

export function TerminalPanelBox(props: ComponentProps<typeof TerminalPanel>) {
  const chrome = useTerminalChrome();
  return (
    <div className={`h-full min-h-0 ${chrome.root.className}`} style={GUTTER}>
      <TerminalPanel {...props} />
    </div>
  );
}

export function TerminalPageBox() {
  const chrome = useTerminalChrome();
  return (
    <div className={chrome.root.className}>
      <TerminalPage />
    </div>
  );
}

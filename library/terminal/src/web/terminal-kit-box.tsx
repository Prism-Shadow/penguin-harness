/**
 * The terminal's page while the app is still on penguin-ui: the kit reads its dark colours from a
 * `dark` class around its outermost box, so a dark terminal in a light app needs one more.
 */
import { useTerminalChrome } from "./terminal-appearance";
import { TerminalPage } from "./terminal-page";

export function TerminalPageBox() {
  const chrome = useTerminalChrome();
  return (
    <div className={chrome.root.className}>
      <TerminalPage />
    </div>
  );
}

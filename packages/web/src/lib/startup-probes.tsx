import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocalShown } from "./local-first";

// Only the chat shell defers its background work. A page opened directly (including an
// embedded page without a sidebar) can read its controls as soon as it mounts.
const StartupProbes = createContext(true);

export function useStartupProbes(): boolean {
  return useContext(StartupProbes);
}

export function StartupProbeGate({
  pathname,
  signedIn = true,
  children,
}: {
  pathname: string;
  signedIn?: boolean;
  children: ReactNode;
}) {
  const shown = useLocalShown();
  const chat = pathname === "/" || pathname === "/chat" || pathname.startsWith("/chat/");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!signedIn) {
      setReady(false);
      return;
    }
    if (ready) return;
    if (!chat) {
      setReady(true);
      return;
    }
    // Give history and the composer 1.5 s after the session list. A failed or disabled
    // list must not suppress notices forever, so a separate fallback starts at mount.
    // A prewarmed tray window or background tab can stay hidden indefinitely.
    // Start its grace period on first reveal, not during Windows sign-in.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => setReady(true), shown ? 1500 : 6000);
    };
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [signedIn, chat, ready, shown]);
  return (
    <StartupProbes.Provider value={signedIn && (ready || !chat)}>{children}</StartupProbes.Provider>
  );
}

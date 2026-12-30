// What the views share: what each is given, how long an answer takes, how a time is written.
import { useEffect, useState } from "react";
import { Marker, MarkerContent, MarkerIcon, StatusIcon } from "@prismshadow/penguin-kit";
import type dictionaries from "./strings.js";
import type { Strings } from "./strings.js";
import type { Tickets } from "./tickets.js";

export type Language = keyof typeof dictionaries;
/** Where the page is: the list, a new question, or one question by its id. */
export type Place = "/" | "/new" | `/q/${string}`;
export interface View {
  copy: Strings;
  language: Language;
  store: Tickets;
  go: (place: Place) => void;
}
export interface Draft {
  draft: string;
  setDraft: (text: string) => void;
}

/** The longest question the server takes. */
export const LONGEST = 20000;

// A rough two-minute budget, not a completion promise. Once exceeded, say the lookup is taking
// longer; never reset the countdown or claim an answer is ready.
export function useEstimate(since: string | undefined, copy: Strings): string {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (since === undefined) return;
    setNow(Date.now());
    const timer = setInterval(() => !document.hidden && setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const minutes = Math.ceil(2 - Math.max(0, now - Date.parse(since ?? "")) / 60_000);
  return minutes > 0 ? copy.estimate(minutes) : copy.takingLonger;
}

/** A moment as short as it can be said; with `hour`, an older day has its hour too. */
export function when(at: string, language: Language, hour = false): string {
  const date = new Date(at);
  const now = new Date();
  return date.toLocaleString(
    language === "zh" ? "zh-CN" : "en-US",
    now.toDateString() === date.toDateString()
      ? { hour: "2-digit", minute: "2-digit" }
      : {
          ...(now.getFullYear() !== date.getFullYear() && { year: "numeric" }),
          month: "short",
          day: "numeric",
          ...(hour && { hour: "2-digit", minute: "2-digit" }),
        },
  );
}

/** What went wrong with the last thing sent, above the box that still holds its words. */
export const Refused = ({ children }: { children: string | null }) =>
  children && (
    <Marker role="alert" className="mb-2">
      <MarkerIcon>
        <StatusIcon status="error" />
      </MarkerIcon>
      <MarkerContent>{children}</MarkerContent>
    </Marker>
  );

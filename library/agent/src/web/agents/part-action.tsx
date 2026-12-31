/**
 * The button that adds to what an Agent's page shows, at the right of the page's title: it stands in
 * one place however long the list under it is. The page (agent-settings-page.tsx) has the place, the
 * part has the button.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The place beside the title: null until it is there, undefined where no page has one. */
export const PartActionPlace = createContext<HTMLElement | null | undefined>(undefined);

export function PartAction({ children }: { children: ReactNode }) {
  const place = useContext(PartActionPlace);
  if (place === undefined) return <div className="flex justify-end">{children}</div>;
  return place === null ? null : createPortal(children, place);
}

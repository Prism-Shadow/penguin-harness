/** A link to a place, from the panel: in the view the reader is in when that one draws it. */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { writeAddress } from "../../lib/map/address";

/** The page's answer to where a place opens. */
export const PlaceHref = createContext<(id: string) => string>((id) => writeAddress({ id }));

export function PlaceLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link className="map-place-link" to={useContext(PlaceHref)(id)}>
      {children}
    </Link>
  );
}

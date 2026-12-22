/** A link to a place, from the panel or the outline: the map flies there. */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { writeAddress } from "../../lib/map/address";

export function PlaceLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link className="map-place-link" to={writeAddress({ id })}>
      {children}
    </Link>
  );
}

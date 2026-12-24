/** A link to a place. */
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

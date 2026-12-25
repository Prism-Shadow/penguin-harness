/** A link to a place. */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { writeAddress } from "../../lib/map/address";

export function PlaceLink({
  id,
  still,
  children,
}: {
  id: string;
  /** Leaves the page where it is, instead of bringing the place into sight. */
  still?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      className="map-place-link"
      to={writeAddress({ id })}
      state={still ? { still } : undefined}
    >
      {children}
    </Link>
  );
}

/** A plain tree whose lines may be whole sentences: repositories, and Skills by task. */
import type { ReactNode } from "react";
import "./listing.css";

export interface ListingItem {
  key: string;
  body: ReactNode;
  children?: ListingItem[];
  /** The last line of a tree that says where its contents go. */
  arrow?: boolean;
}

export function Listing({ items }: { items: readonly ListingItem[] }) {
  return (
    <ul className="ls">
      {items.map(({ key, body, children, arrow }) => (
        <li key={key} data-arrow={arrow ? "" : undefined}>
          <div className="ls-line">{body}</div>
          {children && children.length > 0 && <Listing items={children} />}
        </li>
      ))}
    </ul>
  );
}

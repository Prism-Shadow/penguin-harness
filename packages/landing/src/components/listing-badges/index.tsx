/**
 * The two listings the product stands on, as their sites draw them on a light ground. Both stay so
 * in the dark theme: the dark pictures have no colour.
 *
 * Their sites can be slow or out of reach. Until a picture is there our own small one stands in,
 * which comes with the page's code: the same badge without its score or votes, which would go stale.
 */
import { useState } from "react";
import { S } from "../../lib/strings";
import { ExternalLink, ExternalLinkScope } from "../external-link";
import artwork from "./artwork.json";
import productHunt from "./product-hunt.svg?inline";
import watcha from "./watcha.webp?inline";

/** Both pictures fill the same box, so that one takes the other's place without a jump. */
function ListingBadge({
  href,
  src,
  standIn,
  label,
}: {
  href: string;
  src: string;
  standIn: string;
  label: string;
}) {
  const [ready, setReady] = useState(false);
  return (
    <ExternalLink
      href={href}
      aria-label={label}
      className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="relative block aspect-[250/54] w-full">
        {!ready && (
          <img
            alt=""
            width="250"
            height="54"
            src={standIn}
            data-stand-in=""
            className="absolute inset-0 h-full w-full object-contain"
          />
        )}
        <img
          alt=""
          width="250"
          height="54"
          src={src}
          fetchPriority="low"
          onLoad={({ currentTarget }) =>
            // Shown once it can be painted at once: the large one takes a moment to unpack.
            void currentTarget.decode().then(
              () => setReady(true),
              () => {},
            )
          }
          onError={() => setReady(false)}
          className={`absolute inset-0 h-full w-full object-contain ${ready ? "visible" : "invisible"}`}
        />
      </span>
    </ExternalLink>
  );
}

export function ListingBadges({ className = "mx-auto max-w-[360px]" }: { className?: string }) {
  return (
    <ExternalLinkScope>
      <div className={`flex items-center justify-center gap-2 ${className}`}>
        <ListingBadge
          href="https://www.producthunt.com/products/penguinharness"
          src={artwork.productHunt}
          standIn={productHunt}
          label={S.hero.productHuntBadge}
        />
        <ListingBadge
          href="https://watcha.cn/products/penguinharness"
          src={artwork.watcha}
          standIn={watcha}
          label={S.hero.watchaBadge}
        />
      </div>
    </ExternalLinkScope>
  );
}

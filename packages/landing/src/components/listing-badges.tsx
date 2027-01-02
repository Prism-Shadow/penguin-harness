/**
 * The two listings the product stands on, as their sites draw them on a light ground. Both stay so
 * in the dark theme: the dark pictures have no colour.
 */
import { useState } from "react";
import { S } from "../lib/strings";
import { ExternalLink, ExternalLinkScope } from "./external-link";

/** The link and its reserved bounds are available while the external artwork loads. */
function ListingBadge({
  href,
  src,
  name,
  label,
}: {
  href: string;
  src: string;
  name: string;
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
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center rounded-md border border-gray-300 bg-white text-sm font-semibold text-gray-800"
          >
            {name}
          </span>
        )}
        <img
          alt=""
          width="250"
          height="54"
          src={src}
          onLoad={() => setReady(true)}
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
          src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1202577&theme=neutral&t=1784804711946"
          name="Product Hunt"
          label={S.hero.productHuntBadge}
        />
        <ListingBadge
          href="https://watcha.cn/products/penguinharness"
          src="https://watcha.cn/api/v2/products/penguinharness/badge?style=1&dark=false"
          name={S.hero.watcha}
          label={S.hero.watchaBadge}
        />
      </div>
    </ExternalLinkScope>
  );
}

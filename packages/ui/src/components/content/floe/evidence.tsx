/** Where a figure comes from and when it was read: one quiet line, the source a link if it has an address. */
import type { FloeEvidence } from "@prismshadow/floe";
import { useProseLinkResolver } from "../prose/prose-links";
import { useFloeStrings } from "./host";

export function hasEvidence(props: FloeEvidence): boolean {
  return props.source !== undefined || props.asOf !== undefined || props.href !== undefined;
}

/** A link in a block opens the way every other link of the reply does. */
function SourceLink({ href, children }: { href: string; children: string }) {
  const behavior = useProseLinkResolver()(href);
  return (
    <a href={href} {...behavior}>
      {children}
    </a>
  );
}

export function Evidence({ source, href, asOf }: FloeEvidence) {
  const t = useFloeStrings();
  const name = source ?? (href !== undefined ? t.source : undefined);
  return (
    <span className="floe-evidence">
      {name !== undefined && (
        <span>
          {source !== undefined && `${t.source}: `}
          {href !== undefined ? <SourceLink href={href}>{name}</SourceLink> : name}
        </span>
      )}
      {asOf !== undefined && <span>{t.asOf(asOf)}</span>}
    </span>
  );
}

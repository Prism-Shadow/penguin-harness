/**
 * The official plugins that come with an installation, by where each takes effect. By name alone;
 * one that has something in what is lit is lit with it.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { SHIPPED_GROUPS } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import "./shipped.css";

/** By its folder in the tree of the code. */
const isLit = (id: string, lit: Lit | null) =>
  ["extensions/plugins", "libraries"].some((folder) => lit?.entries.has(`${folder}/${id}`));

export function Shipped({ lit }: { lit: Lit | null }) {
  const { locale } = useSiteLocale();
  const words = S.map.board.shipped;
  return (
    <section className="cv-group sp" aria-labelledby="bd-shipped">
      <h3 id="bd-shipped">
        {words.title} <span>{words.from}</span>
      </h3>
      <dl>
        {SHIPPED_GROUPS.map((group) => (
          <div key={group} data-group={group}>
            <dt>{words.groups[group]}</dt>
            <dd>
              {world.shipped[group].map(({ id, title, href }) => {
                const shown = {
                  "data-plugin": id,
                  "data-lit": isLit(id, lit) ? "" : undefined,
                  children: title[locale],
                };
                return href ? (
                  <a
                    key={id}
                    {...shown}
                    href={href[locale].startsWith("/") ? siteHref(href[locale]) : href[locale]}
                    target="_blank"
                    rel="noreferrer"
                  />
                ) : (
                  <span key={id} {...shown} />
                );
              })}
            </dd>
          </div>
        ))}
      </dl>
      <p className="sp-others">{words.others}</p>
    </section>
  );
}

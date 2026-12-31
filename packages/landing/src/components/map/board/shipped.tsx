/**
 * The official plugins that come with an installation, by where each takes effect. By name alone:
 * pointing at one lights its modules, code, commands and Skills, and it is lit with any of them.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { SHIPPED_GROUPS } from "../../../../../docs/map/src/types";
import { world } from "../../../lib/map/data";
import type { Lit } from "../../../lib/map/lit";
import { keyOf } from "../../../lib/map/plugins";
import { S } from "../../../lib/strings";
import type { Pointing } from "./tree";
import "./shipped.css";

export function Shipped({
  lit,
  active,
  chosen,
  onPoint,
  onChoose,
}: Pointing & {
  lit: Lit | null;
  /** What is lit, and whether it is held. */
  active: string | null;
  chosen: string | null;
}) {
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
              {world.shipped[group].map((plugin) => {
                const key = keyOf(plugin);
                const shown = active === key || plugin.entries.some((id) => lit?.entries.has(id));
                return (
                  <button
                    key={key}
                    type="button"
                    data-plugin={plugin.id}
                    data-lit={shown ? "" : undefined}
                    aria-pressed={chosen === key}
                    aria-describedby={active === key ? "bd-used" : undefined}
                    onPointerEnter={() => onPoint(key)}
                    onPointerLeave={() => onPoint(null)}
                    onFocus={() => onPoint(key)}
                    onBlur={() => onPoint(null)}
                    onClick={() => onChoose(key)}
                  >
                    {plugin.title[locale]}
                  </button>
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

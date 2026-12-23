/**
 * Which plugins and repositories are there? The form of the CNCF landscape: a band for each
 * question, its title along the left, titled frames in it and a tile for each thing. What most
 * people meet first has a large tile.
 */
import type { CSSProperties } from "react";
import { AppTileIcon, pluginArtOf, useSiteLocale } from "@prismshadow/penguin-ui/site";
import {
  ANATOMY,
  ANATOMY_PLACE,
  ANATOMY_TITLE,
  TILE_ICONS,
  TILE_TITLES,
  ecosystem,
  landscape,
} from "../../../lib/map/views/ecosystem";
import type { ViewProps } from "../../../lib/map/views/types";
import { MapIcon } from "../map-icon";
import { Box, Boxes, Diagram, Layer } from "./kit";
import "./ecosystem.css";

const columnsOf = (count: number) => ({ "--columns": count }) as CSSProperties;

/** A plugin's own artwork, else a line icon; a repository without one is a name alone. */
function LandscapeTile({ id, large }: { id: string; large: boolean }) {
  const icon = TILE_ICONS[id];
  const art = icon ? undefined : pluginArtOf(`@penguinharness/${id.replace(/^.*\//, "")}`);
  return (
    <Box
      id={id}
      title={TILE_TITLES[id]}
      className={`mv-ecosystem-tile ${large ? "mv-ecosystem-large" : ""}`}
    >
      {icon && <MapIcon name={icon} />}
      {art && <AppTileIcon art={art} size={large ? 40 : 22} />}
    </Box>
  );
}

export function EcosystemView(props: ViewProps) {
  const { locale } = useSiteLocale();
  const { nodes } = props;
  const isLarge = (id: string) => {
    const node = nodes.get(id);
    return (node?.kind === "plugin" && node.weight < 3) || node?.weight === 1;
  };
  return (
    <Diagram id="ecosystem" data={ecosystem} view={props}>
      <div className="mv-ecosystem-anatomy">
        <Layer id={ANATOMY_PLACE} title={ANATOMY_TITLE} tone="extension">
          <Boxes ids={ANATOMY}>
            {(id) => (
              <Box id={id}>
                <MapIcon name={TILE_ICONS[id]!} />
              </Box>
            )}
          </Boxes>
        </Layer>
      </div>
      {landscape(nodes).map(({ id, place, title, tone, columns, categories }) => (
        <Layer key={id} id={place} title={title} tone={tone} className="mv-ecosystem-band">
          <div className="mv-ecosystem-categories" style={columnsOf(columns)}>
            {categories.map((category) => (
              <section
                key={category.id}
                className="mv-ecosystem-category"
                style={columnsOf(category.columns)}
              >
                <h3>{category.title[locale]}</h3>
                <Boxes ids={category.holds}>
                  {(one) => <LandscapeTile id={one} large={isLarge(one)} />}
                </Boxes>
              </section>
            ))}
          </div>
        </Layer>
      ))}
    </Diagram>
  );
}

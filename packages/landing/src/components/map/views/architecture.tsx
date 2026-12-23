/** What it is made of: a stack of coloured layers, as people know it from Android. */
import {
  CORE_PLUGINS,
  ENGINE,
  EXTENSIONS,
  PLUGINS,
  SYSTEM,
  architecture,
  capabilityGroups,
  entrances,
  libraries,
  scenarios,
} from "../../../lib/map/views/architecture";
import type { ViewProps } from "../../../lib/map/views/types";
import { Box, Boxes, Diagram, Layer, useDiagram } from "./kit";
import "./architecture.css";

function GroupName({ id }: { id: string }) {
  const { textOf, locale } = useDiagram();
  return <h3>{textOf(id)?.title[locale]}</h3>;
}

/** An area's one number, as the atlas counts it. */
function Count({ id }: { id: string }) {
  const { textOf, locale } = useDiagram();
  const stat = textOf(id)?.node?.stat;
  return stat ? (
    <>
      {stat.value[locale]} {stat.label[locale]}
    </>
  ) : null;
}

export function ArchitectureView(props: ViewProps) {
  const { nodes } = props;
  return (
    <Diagram id="architecture" data={architecture} view={props}>
      <Layer id="scenarios" tone="scenario" count={<Count id="scenarios" />} className="mv-needs">
        <Boxes ids={scenarios(nodes)} />
      </Layer>
      <Layer id="entrances" tone="entrance" count={<Count id="entrances" />} className="mv-ways">
        <Boxes ids={entrances(nodes)} />
      </Layer>
      <Layer
        id="capabilities"
        tone="capability"
        count={<Count id="capabilities" />}
        className="mv-abilities"
      >
        <div>
          {capabilityGroups(nodes).map(({ id, capabilities }) => (
            <section key={id}>
              <GroupName id={id} />
              <Boxes ids={capabilities} icon="art" iconSize={28} />
            </section>
          ))}
        </div>
      </Layer>
      <div className="mv-lower">
        <div>
          <Layer
            id="libraries"
            tone="library"
            count={<Count id="libraries" />}
            className="mv-parts"
          >
            <Boxes ids={libraries(nodes)} />
          </Layer>
          <Layer id="engine" tone="engine" count={<Count id="engine" />}>
            <Boxes ids={ENGINE} />
          </Layer>
          <Layer title={{ zh: "系统", en: "System" }} tone="storage">
            <Boxes ids={SYSTEM.map(({ id }) => id)}>
              {(one) => <Box id={one} title={SYSTEM.find(({ id }) => id === one)!.title} />}
            </Boxes>
          </Layer>
        </div>
        <Layer
          id="extensions"
          tone="extension"
          count={<Count id="extensions" />}
          className="mv-side"
        >
          <Boxes ids={EXTENSIONS}>
            {(one) => <Box id={one} title={one === CORE_PLUGINS ? PLUGINS : undefined} />}
          </Boxes>
        </Layer>
      </div>
    </Diagram>
  );
}

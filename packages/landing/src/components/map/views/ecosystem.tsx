/** Which plugins and repositories there are. */
import { ecosystem } from "../../../lib/map/views/ecosystem";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function EcosystemView(props: ViewProps) {
  return (
    <Diagram id="ecosystem" data={ecosystem} view={props}>
      {null}
    </Diagram>
  );
}

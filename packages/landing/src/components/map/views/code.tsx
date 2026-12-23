/** Where things are in the repository, and how big it has grown. */
import { code } from "../../../lib/map/views/code";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function CodeView(props: ViewProps) {
  return (
    <Diagram id="code" data={code} view={props}>
      {null}
    </Diagram>
  );
}

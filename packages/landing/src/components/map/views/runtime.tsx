/** What runs where, and who talks to whom. */
import { runtime } from "../../../lib/map/views/runtime";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function RuntimeView(props: ViewProps) {
  return (
    <Diagram id="runtime" data={runtime} view={props}>
      {null}
    </Diagram>
  );
}

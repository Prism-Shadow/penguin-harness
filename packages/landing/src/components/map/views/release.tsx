/** How a change reaches a user. */
import { release } from "../../../lib/map/views/release";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function ReleaseView(props: ViewProps) {
  return (
    <Diagram id="release" data={release} view={props}>
      {null}
    </Diagram>
  );
}

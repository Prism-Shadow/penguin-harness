/** What to know before relying on it. */
import { conventions } from "../../../lib/map/views/conventions";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function ConventionsView(props: ViewProps) {
  return (
    <Diagram id="conventions" data={conventions} view={props}>
      {null}
    </Diagram>
  );
}

/** What happens when a message is sent. */
import { task } from "../../../lib/map/views/task";
import type { ViewProps } from "../../../lib/map/views/types";
import { Diagram } from "./kit";

export function TaskView(props: ViewProps) {
  return (
    <Diagram id="task" data={task} view={props}>
      {null}
    </Diagram>
  );
}

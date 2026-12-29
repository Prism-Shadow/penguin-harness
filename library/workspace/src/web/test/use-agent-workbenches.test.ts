// @vitest-environment jsdom
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { WORKBENCH_UPDATED_EVENT } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { useAgentWorkbenches } from "../use-agent-workbenches";

afterEach(unmountAll);

it("opens the installed reader when its update event overtakes the install refresh", async () => {
  let feeds!: ReturnType<typeof useAgentWorkbenches>;
  function Files() {
    feeds = useAgentWorkbenches("project", "agent", null);
    return null;
  }
  const server = stubFetch(() => json({ workbenches: [] }));
  await mount(h(Files));
  await waitFor(() => feeds.rows !== null);
  server.answer(() => json({ workbenches: [{ id: "press", tabs: [] }] }));
  await run(async () => {
    const installed = feeds.afterInstall();
    const selection = feeds.atSelection();
    window.dispatchEvent(
      new CustomEvent(WORKBENCH_UPDATED_EVENT, {
        detail: { projectId: "project", agentId: "agent" },
      }),
    );
    // An ordinary, earlier selection still must not be sent to the newly installed page.
    expect(await selection).toEqual([]);
    expect((await installed).map((w) => w.id)).toEqual(["press"]);
  });
});

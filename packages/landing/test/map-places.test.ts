/**
 * The Harness Map's views against the repository's own atlas: what a view names exists, what
 * matters is drawn, and every address opens on a box that answers it.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlas, loadContent } from "../../docs/map/src/atlas";
import type { Journey, NodeSummary } from "../../docs/map/src/types";
import { standIn } from "../src/lib/map/thread";
import { architecture } from "../src/lib/map/views/architecture";
import { code } from "../src/lib/map/views/code";
import { conventions } from "../src/lib/map/views/conventions";
import { ecosystem } from "../src/lib/map/views/ecosystem";
import { homeOf } from "../src/lib/map/views/home";
import { release } from "../src/lib/map/views/release";
import { runtime } from "../src/lib/map/views/runtime";
import { task } from "../src/lib/map/views/task";
import type { ViewData, ViewId } from "../src/lib/map/views/types";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const VIEWS: Record<ViewId, ViewData> = {
  architecture,
  runtime,
  task,
  code,
  ecosystem,
  release,
  conventions,
};

const isArea = ({ kind }: NodeSummary) => kind === "region" || kind === "group";

describe("the views of the Harness Map", () => {
  let nodes: ReadonlyMap<string, NodeSummary>;
  let journeys: readonly Journey[];
  const drawnBy = (view: ViewId) => new Set(VIEWS[view].places(nodes));
  beforeAll(async () => {
    const content = await loadContent(path.join(REPO, "packages/docs/map/content"));
    const { atlas } = buildAtlas(REPO, content);
    journeys = atlas.journeys;
    nodes = new Map(atlas.nodes.map((node) => [node.id, node]));
  }, 120_000);

  it.each(Object.keys(VIEWS) as ViewId[])("%s names only places that exist", (view) => {
    const { items = {} } = VIEWS[view];
    const named = [...drawnBy(view), ...Object.values(items).flatMap(({ places }) => places ?? [])];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((id) => !nodes.has(id))).toEqual([]);
  });

  it("draw every place that matters", () => {
    const drawn = new Set((Object.keys(VIEWS) as ViewId[]).flatMap((view) => [...drawnBy(view)]));
    const missing = [...nodes.values()].filter(
      (node) => node.weight === 1 && !isArea(node) && !drawn.has(node.id),
    );
    expect(missing.map(({ id }) => id)).toEqual([]);
  });

  it("mark a box for every address, in the view it opens", () => {
    const lost = [...nodes.values()].filter((node) => {
      if (isArea(node)) return false;
      const at = standIn(nodes, drawnBy(homeOf(node)), node.id);
      return at === null;
    });
    expect(lost.map(({ id }) => `${id} in ${homeOf(nodes.get(id)!)}`)).toEqual([]);
  });

  it("mark a box in Architecture for every step of every example", () => {
    const drawn = drawnBy("architecture");
    const steps = journeys.flatMap(({ id, steps }) => steps.map(({ node }) => `${id}: ${node}`));
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter((step) => standIn(nodes, drawn, step.split(": ")[1]!) === null)).toEqual(
      [],
    );
  });
});

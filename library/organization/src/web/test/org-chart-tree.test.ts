/**
 * org-chart-tree.ts unit tests: the reporting line as a DFS tree from the CEO with the
 * detached set apart, the subtree an employee may not be moved under, and the nested boxes the
 * kit's OrgChart draws.
 */
import { describe, expect, it } from "vitest";
import {
  buildChartTree,
  chartNodes,
  managerCandidates,
  subtreeIds,
} from "@prismshadow/penguin-library-organization/web/company/org-chart-tree";

const employees = [
  { agentId: "ceo", reportsTo: null },
  { agentId: "cto", reportsTo: "ceo" },
  { agentId: "dev1", reportsTo: "cto" },
  { agentId: "dev2", reportsTo: "cto" },
  { agentId: "cfo", reportsTo: "ceo" },
];

describe("buildChartTree", () => {
  it("walks the tree in DFS preorder from the CEO with depths", () => {
    const { nodes, detached } = buildChartTree(employees, "ceo");
    expect(nodes.map((n) => [n.id, n.depth])).toEqual([
      ["ceo", 0],
      ["cto", 1],
      ["dev1", 2],
      ["dev2", 2],
      ["cfo", 1],
    ]);
    expect(detached).toEqual([]);
  });

  it("lists employees whose chain never reaches the CEO as detached, cycles included", () => {
    const { nodes, detached } = buildChartTree(
      [...employees, { agentId: "x", reportsTo: "y" }, { agentId: "y", reportsTo: "x" }],
      "ceo",
    );
    expect(nodes.map((n) => n.id)).toEqual(["ceo", "cto", "dev1", "dev2", "cfo"]);
    expect(detached).toEqual(["x", "y"]);
  });

  it("a missing CEO leaves everyone detached rather than inventing a root", () => {
    expect(buildChartTree(employees.slice(1), "ceo")).toEqual({
      nodes: [],
      detached: ["cto", "dev1", "dev2", "cfo"],
    });
  });
});

describe("subtreeIds and managerCandidates", () => {
  it("collects an employee and every descendant, which are exactly who it may not report to", () => {
    expect([...subtreeIds(employees, "cto")].sort()).toEqual(["cto", "dev1", "dev2"]);
    expect(managerCandidates(employees, "cto").map((e) => e.agentId)).toEqual(["ceo", "cfo"]);
    expect(managerCandidates(employees, "dev1").map((e) => e.agentId)).toEqual([
      "ceo",
      "cto",
      "dev2",
      "cfo",
    ]);
  });
});

describe("chartNodes", () => {
  it("nests the preorder list as the tree is", () => {
    expect(chartNodes(buildChartTree(employees, "ceo").nodes)).toEqual([
      {
        id: "ceo",
        children: [
          {
            id: "cto",
            children: [
              { id: "dev1", children: [] },
              { id: "dev2", children: [] },
            ],
          },
          { id: "cfo", children: [] },
        ],
      },
    ]);
  });
});

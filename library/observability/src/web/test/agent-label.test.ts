/**
 * How the Cost Center names an Agent.
 *
 * - An Agent of the Project reads by its display name.
 * - An Agent that is gone reads by its id: its usage is still listed.
 * - Two Agents of one name are told apart by their ids.
 */
import { expect, it } from "vitest";
import { agentLabeller } from "@prismshadow/penguin-library-observability/web/usage/agent-label";

it("names each Agent so that no two rows read the same", () => {
  const label = agentLabeller([
    { agentId: "default_agent", name: "General Agent" },
    { agentId: "reviewer_a", name: "Reviewer" },
    { agentId: "reviewer_b", name: "Reviewer" },
  ]);
  expect(label("default_agent")).toBe("General Agent");
  expect(label("deleted_agent")).toBe("deleted_agent");
  expect(label("reviewer_a")).toBe("Reviewer (reviewer_a)");
  expect(label("reviewer_b")).toBe("Reviewer (reviewer_b)");
});

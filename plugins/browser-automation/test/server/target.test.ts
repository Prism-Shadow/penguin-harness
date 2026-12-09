/**
 * What a request names on the page: a ref written either way, a selector with its index, or a
 * point.
 */
import { describe, expect, it } from "vitest";
import { describeTarget, targetFrom } from "../../src/server/target.js";

describe("the target a request names", () => {
  it("is a ref, a selector with its index, or a point, in that order of precedence", () => {
    expect(targetFrom({ ref: "@12" })).toEqual({ ref: "12" });
    expect(targetFrom({ ref: "12", selector: "#a" })).toEqual({ ref: "12" });
    expect(targetFrom({ selector: "@7" })).toEqual({ ref: "7" });
    expect(targetFrom({ selector: " #go ", index: 2 })).toEqual({ selector: "#go", index: 2 });
    expect(targetFrom({ selector: "#go" })).toEqual({ selector: "#go" });
    expect(targetFrom({ x: 10, y: 20.5 })).toEqual({ x: 10, y: 20.5 });
    expect(targetFrom({ selector: "  ", x: 1 })).toBeUndefined();
    expect(targetFrom({})).toBeUndefined();
  });

  it("is named in messages as the agent wrote it", () => {
    expect(describeTarget({ selector: "#go" })).toBe("#go");
    expect(describeTarget({ selector: "li", index: 3 })).toBe("li (match 3)");
    expect(describeTarget({ ref: "12" })).toBe("@12");
    expect(describeTarget({ x: 10.4, y: 20.6 })).toBe("the point 10,21");
  });
});

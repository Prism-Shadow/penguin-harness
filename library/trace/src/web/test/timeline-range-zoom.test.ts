import { describe, expect, it } from "vitest";
import { computeTimelineRangeZoom } from "@prismshadow/penguin-library-trace/web/traces/timeline-chart";

describe("dragging across the trace time axis", () => {
  // The scrollport begins at 60. Its sticky labels take 100, leaving 400px for time.
  const pane = { containerLeft: 60, labelWidth: 100, clientWidth: 500 };
  const range = (startX: number, endX: number, currentZoom = 1, scrollLeft = 0) =>
    computeTimelineRangeZoom({ ...pane, startX, endX, currentZoom, scrollLeft });

  it("frames the same window in either drag direction", () => {
    expect(range(260, 460)).toEqual({ startFrac: 0.25, endFrac: 0.75, zoom: 2, scrollLeft: 200 });
    expect(range(460, 260)).toEqual(range(260, 460));
  });

  it("accounts for an already panned and zoomed track", () => {
    expect(range(260, 460, 2, 200)).toEqual({
      startFrac: 0.375,
      endFrac: 0.625,
      zoom: 4,
      scrollLeft: 600,
    });
  });

  it("keeps a click or a drag entirely over labels from changing zoom", () => {
    expect(range(310, 314)).toBeNull();
    expect(range(120, 80)).toBeNull();
  });

  it("clips the selection at both edges and centers tiny ranges within the zoom limit", () => {
    expect(range(0, 600)).toEqual({ startFrac: 0, endFrac: 1, zoom: 1, scrollLeft: 0 });
    expect(range(560, 552)?.zoom).toBe(24);
    expect(range(560, 552)?.scrollLeft).toBe(9200);
    expect(range(356, 364, 24, 3000)?.scrollLeft).toBeCloseTo(3000);
  });
});

/** A provider's speed test. */
import { useCallback, useRef, useState } from "react";
import * as api from "@prismshadow/penguin-web/internal";
import { apiErrorText } from "@prismshadow/penguin-web/internal";
import { type SpeedResult } from "./speed-test";
import { refMapKey, type RowState } from "./model-rows";

/**
 * One real request a model, one after the other, since concurrent ones trip a provider's rate limit.
 * A stop takes effect between two: the one in flight is billed already, and its answer lands.
 */
export function useSpeedTest(projectId: string | null) {
  /** In memory: read against one Project's endpoints and keys, so gone with its table. */
  const [results, setResults] = useState<Map<string, SpeedResult | "pending">>(new Map());
  /** The provider being tested. */
  const [running, setRunning] = useState<string | null>(null);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);
  const clear = useCallback(() => setResults(new Map()), []);

  const run = async (
    providerId: string,
    targets: readonly RowState[],
    /** Why the test leaves a model out; undefined when it tests it. */
    skipReason: (row: RowState) => string | undefined,
  ) => {
    if (!projectId) return;
    stopRef.current = false;
    setRunning(providerId);
    try {
      for (const row of targets) {
        if (stopRef.current) break;
        const key = refMapKey(row.provider, row.modelId);
        const skipped = skipReason(row);
        if (skipped !== undefined) {
          setResults((prev) => new Map(prev).set(key, { ok: false, skipped }));
          continue;
        }
        setResults((prev) => new Map(prev).set(key, "pending"));
        try {
          const res = await api.testModel(projectId, {
            provider: row.provider,
            modelId: row.modelId,
            speed: true,
          });
          setResults((prev) => new Map(prev).set(key, res));
        } catch (e) {
          setResults((prev) =>
            new Map(prev).set(key, {
              ok: false,
              message: apiErrorText(e),
            }),
          );
        }
      }
    } finally {
      setRunning(null);
      setStopping(false);
    }
  };

  return {
    results,
    running,
    stopping,
    run,
    stop: () => {
      stopRef.current = true;
      setStopping(true);
    },
    clear,
  };
}

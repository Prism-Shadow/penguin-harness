/** The first rest of a machine that answered nothing, doubled with each silence up to the most. */
export const MACHINE_REST_MIN_MS = 2_000;
export const MACHINE_REST_MAX_MS = 30_000;

/**
 * Machines that answered none of a reload's questions. A reload asks about every Agent at once, so
 * each reload would hold two dozen more calls on a machine that is down. It rests instead; then one
 * question goes out, and only an answer to that brings the full round back.
 */
export function machineRests(readAgain: () => void) {
  const resting = new Map<
    string,
    { until: number; failures: number; probing: boolean; wake: ReturnType<typeof setTimeout> }
  >();
  return {
    has: (machineId: string) => resting.has(machineId),
    /** Which of the machines rest, and which of those are asked their one question now. */
    round(machineIds: readonly string[]) {
      const rested = new Set(machineIds.filter((id) => resting.has(id)));
      const probed = new Set<string>();
      for (const id of rested) {
        const rest = resting.get(id)!;
        if (rest.probing || rest.until > Date.now()) continue;
        rest.probing = true;
        probed.add(id);
      }
      return { rested, probed };
    },
    heard(machineId: string, answered: boolean, wasProbe: boolean) {
      const rest = resting.get(machineId);
      // The silence of a round sent before the rest began is counted already.
      if (rest === undefined ? answered : !answered && !wasProbe) return;
      clearTimeout(rest?.wake);
      if (answered) {
        resting.delete(machineId);
        readAgain();
        return;
      }
      const failures = (rest?.failures ?? 0) + 1;
      const delay = Math.min(MACHINE_REST_MAX_MS, MACHINE_REST_MIN_MS * 2 ** (failures - 1));
      console.warn(
        `[sessions] machine ${machineId} answered none of a reload's questions; ` +
          `its cached rows are shown and one question probes it in ${delay} ms`,
      );
      const wake = setTimeout(readAgain, delay);
      resting.set(machineId, { until: Date.now() + delay, failures, probing: false, wake });
    },
  };
}

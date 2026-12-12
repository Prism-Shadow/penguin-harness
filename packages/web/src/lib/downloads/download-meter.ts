/**
 * A transfer's speed and time left, from readings of how many bytes have arrived.
 *
 * Readings come at the panel's pace (download-manager.ts samples twice a second), and a link's
 * rate jumps from one to the next, so the speed is smoothed (an exponential average) and the time
 * left is only given once a few readings agree enough to mean something — a figure that swings
 * from "2 s" to "40 min" between frames says less than none.
 */

/** Readings before the time left is shown: the speed has had a second and a half to settle. */
const SETTLE_READINGS = 3;
/** Weight of the newest reading in the average. */
const SMOOTHING = 0.3;

export class DownloadMeter {
  private lastBytes: number;
  private lastAt: number;
  private speed: number | null = null;
  private readings = 0;

  constructor(bytes: number, at: number) {
    this.lastBytes = bytes;
    this.lastAt = at;
  }

  /** Takes a reading; answers the smoothed speed (bytes/s) and the seconds left, when known. */
  read(
    bytes: number,
    at: number,
    total: number | null,
  ): { speed: number | null; remaining: number | null } {
    const elapsed = (at - this.lastAt) / 1000;
    if (elapsed > 0) {
      const rate = Math.max(0, bytes - this.lastBytes) / elapsed;
      this.speed = this.speed === null ? rate : this.speed + SMOOTHING * (rate - this.speed);
      this.readings += 1;
      this.lastBytes = bytes;
      this.lastAt = at;
    }
    const remaining =
      total !== null && this.speed !== null && this.speed > 0 && this.readings >= SETTLE_READINGS
        ? Math.max(0, Math.ceil((total - bytes) / this.speed))
        : null;
    return { speed: this.speed, remaining };
  }
}

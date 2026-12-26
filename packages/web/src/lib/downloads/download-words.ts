/**
 * What the download panel says about each row: the words under the name, the amount, and the
 * state the row is drawn in. Read at render time, so the active language is the one spoken.
 */
import { apiErrorText } from "../api-error";
import { formatBytes } from "../format";
import { transferAmount } from "../history/transfer-amount";
import { S } from "../strings";
import { NETWORK_DROPPED, SAVE_FAILED, failureError } from "./download-manager";
import type { DownloadItem } from "./download-store";

/** Where a download stands, as the download window draws its row. */
export type DownloadPhase = "running" | "waiting" | "done" | "failed" | "stopped";

/** A duration in seconds, in its largest whole unit. */
export function remainingWords(seconds: number): string {
  if (seconds < 60) return S.downloads.seconds(Math.max(1, seconds));
  if (seconds < 3600) return S.downloads.minutes(Math.ceil(seconds / 60));
  return S.downloads.hours(Math.ceil(seconds / 3600));
}

/**
 * A speed in bytes per second, in at most three figures: whole from 10 of a unit up (`492KB`,
 * `45KB`, not `491.7KB`), one decimal below it (`1.2MB`), and the next unit from 1000 up. The
 * tenth of a jittery reading says nothing, and the line beside the amount keeps its room in a
 * narrow column.
 */
export function speedFigure(bytesPerSecond: number): string {
  const bytes = Math.round(bytesPerSecond);
  if (bytes < 1000) return `${bytes}B`;
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  for (let i = 0; ; i++) {
    // Rounded first, then the unit is checked, so 999.7 KB carries into 1MB.
    const figure = value >= 10 ? String(Math.round(value)) : String(Number(value.toFixed(1)));
    if (Number(figure) < 1000 || i === units.length - 1) return `${figure}${units[i]}`;
    value /= 1024;
  }
}

/** Why a row stopped short, in the reader's words. */
export function failureWords(item: DownloadItem): string {
  const failure = item.failure;
  if (failure === null) return S.downloads.networkDropped;
  if (failure.code === NETWORK_DROPPED) return S.downloads.networkDropped;
  if (failure.code === SAVE_FAILED) return S.downloads.saveFailed;
  return failure.status === null
    ? apiErrorText(failureError(failure))
    : S.downloads.failedWith(failure.status, apiErrorText(failureError(failure)));
}

export function phaseOf(item: DownloadItem): DownloadPhase {
  switch (item.state) {
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    case "done":
      return "done";
    case "failed":
      return "failed";
    default:
      return "stopped";
  }
}

/**
 * The amount so far against the whole, in the whole's unit and padded to its width
 * (transfer-amount.ts), so nothing on the line moves as the bytes count up — at three figures,
 * like the speed beside it, so the line fits a narrow column; the received figure alone while
 * the whole is unknown.
 */
export function amountWords(item: DownloadItem): string | null {
  if (item.total === null) return item.received > 0 ? formatBytes(item.received) : null;
  return transferAmount(item.received, item.total, { threeFigures: true });
}

/** The words under the name. */
export function statusWords(item: DownloadItem): string {
  switch (item.state) {
    case "running": {
      if (item.speed === null) return S.downloads.starting;
      const speed = S.downloads.speed(speedFigure(item.speed));
      return item.remaining === null
        ? speed
        : S.downloads.speedAndLeft(speed, remainingWords(item.remaining));
    }
    case "waiting":
      return S.downloads.waiting;
    case "done":
      return formatBytes(item.total ?? item.received);
    case "failed":
      return failureWords(item);
    case "cancelled":
      return S.downloads.cancelled;
    case "interrupted":
      return S.downloads.interrupted;
  }
}

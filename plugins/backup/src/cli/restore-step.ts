/**
 * `penguin backup restore` as the desktop shell's step for the page (`CliCommandData.shellStep`):
 * what it writes instead of the person's lines. Each line on stdout is one JSON object:
 *
 * - `{"result": {"plan": …}}` — a dry run's summary and plan, as the page's restore steps show it;
 * - `{"event": {"step", "bytesRead"?, "totalBytes"?}}` — where a restore stands, at most four times
 *   a second, and at once on a new step;
 * - `{"result": {"report": …}}` — the restore's report;
 * - `{"error": {"code", "message"}}` — why it refused or failed (a RestoreError's code).
 *
 * The passphrase of the backup's secrets is what the shell pipes into stdin; nothing is asked.
 */
import type {
  RestorePlanView,
  RestoreReportDto,
  RestoreStepEvent,
  RestoreStepResult,
} from "../types.js";
import type { RestorePlan, RestoreProgress, RestoreReport } from "../restore/index.js";

/** The fastest a moving restore is reported; a new step is reported at once. */
const EVENT_EVERY_MS = 250;

const writeLine = (line: object): void => {
  process.stdout.write(`${JSON.stringify(line)}\n`);
};

/** The plan as the page shows it. */
export function planView(
  plan: RestorePlan,
  extra: { bytes: number; root: string; appVersion: string },
): RestorePlanView {
  const { manifest } = plan;
  return {
    createdAt: manifest.createdAt,
    source: {
      os: manifest.source.os,
      arch: manifest.source.arch,
      root: manifest.source.root,
      home: manifest.source.home,
    },
    version: manifest.app.version,
    appVersion: extra.appVersion,
    versionDiffers: plan.versionDiffers,
    counts: {
      projects: manifest.counts.projects,
      agents: manifest.counts.agents,
      sessions: manifest.counts.sessions,
    },
    bytes: extra.bytes,
    secrets: manifest.contents.secrets === "encrypted",
    existing: plan.existing,
    aside: plan.aside,
    root: extra.root,
    workspaces: plan.workspaces.map((w) => ({
      from: w.from,
      suggested: w.suggested,
      packed: w.packed,
    })),
  };
}

/** The report as the wire states it: an assignment that fails to compile if they drift. */
const reportDto = (report: RestoreReport): RestoreReportDto => report;

/** Writes a shell step's lines. */
export class RestoreStepWriter {
  private lastAt = 0;
  private lastStep: string | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Reports where the restore stands, throttled while one step moves. */
  readonly progress = (p: RestoreProgress): void => {
    const at = this.now();
    if (p.step === this.lastStep && at - this.lastAt < EVENT_EVERY_MS) return;
    this.lastStep = p.step;
    this.lastAt = at;
    const event: RestoreStepEvent = {
      step: p.step,
      ...(p.bytesRead !== undefined ? { bytesRead: p.bytesRead } : {}),
      ...(p.totalBytes !== undefined ? { totalBytes: p.totalBytes } : {}),
    };
    writeLine({ event });
  };

  plan(plan: RestorePlanView): void {
    writeLine({ result: { plan } satisfies RestoreStepResult });
  }

  report(report: RestoreReport): void {
    writeLine({ result: { report: reportDto(report) } satisfies RestoreStepResult });
  }

  error(code: string, message: string): void {
    writeLine({ error: { code, message } });
  }
}

/** What the shell piped into stdin, without one trailing line break; undefined when nothing. */
export async function pipedPassphrase(
  stdin: NodeJS.ReadableStream = process.stdin,
): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  }
  const text = Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
  return text === "" ? undefined : text;
}

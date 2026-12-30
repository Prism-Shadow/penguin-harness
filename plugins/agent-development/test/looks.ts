/**
 * Many looks at pages, side by side in one browser. look.mjs mostly waits: for a page to come to
 * rest, for a ring to be drawn. Each look is the command as an Agent calls it, in a storage of its
 * own; only the browser is there already (PENGUIN_LOOK_BROWSER as an address).
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The browser to look with, or undefined on a machine without one. */
export const browser = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((file) => existsSync(file));

export interface Looked {
  code: number;
  out: string;
  err: string;
}

const script = fileURLToPath(new URL("../skills/penguin-plugin/scripts/look.mjs", import.meta.url));
/** look.mjs by itself, which starts and ends a browser of its own. */
export const lookAlone = (args: string[], env: NodeJS.ProcessEnv = {}): Promise<Looked> =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [script, ...args],
      { env: { ...process.env, ...env } },
      (error, out, err) =>
        resolve({ code: typeof error?.code === "number" ? error.code : 0, out, err }),
    );
  });

/** On four cores the pages still answer in time; each uses the processor for a tenth of its look. */
const AT_ONCE = 12;

export class Looks {
  #running = 0;
  readonly #waiting: (() => void)[] = [];
  private constructor(
    private readonly child: ChildProcess,
    private readonly address: string,
    private readonly profile: string,
  ) {}

  static async start(): Promise<Looks> {
    const profile = await mkdtemp(path.join(tmpdir(), "looks-"));
    const child = spawn(
      browser!,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--disable-extensions",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--disable-breakpad",
        "--disable-crash-reporter",
        "--hide-scrollbars=false",
        "--use-mock-keychain",
        "--password-store=basic",
        // A page behind another one is drawn, and its clock runs, as if it were in front.
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    const address = await new Promise<string>((resolve, reject) => {
      let said = "";
      child.stderr!.on("data", (chunk) => {
        const found = /listening on (ws:\S+)/.exec((said += chunk));
        if (found) resolve(found[1]!);
      });
      child.on("error", reject);
      child.on("exit", () => reject(new Error(`the browser ended: ${said}`)));
    });
    return new Looks(child, address, profile);
  }

  readonly at = async (args: string[]): Promise<Looked> => {
    if (this.#running >= AT_ONCE) await new Promise<void>((go) => this.#waiting.push(go));
    else this.#running++;
    try {
      return await lookAlone(args, { PENGUIN_LOOK_BROWSER: this.address });
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#running--;
    }
  };

  async stop(): Promise<void> {
    const ended = new Promise((resolve) => this.child.once("exit", resolve));
    this.child.kill("SIGKILL");
    await ended;
    await rm(this.profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

/**
 * Image Studio: each brief opens a Session of the Agent, which runs `penguin tools t2i` in it.
 *
 *   GET  /jobs                          the briefs, newest first
 *   POST /jobs                          { id, prompt, ratio, lang, references? } starts one (an id
 *                                       already taken answers that brief)
 *   GET  /jobs/:id                      the brief and its Session's result
 *   GET  /jobs/:id/references/:name     one of its reference images
 *   POST /jobs/:id/stop-requested       marks it cancelled by the person
 *
 * A brief's reference images (`{ data: <base64> }`, at most MAX_REFERENCES, each a PNG, JPEG, GIF
 * or WebP by its bytes and at most MAX_REFERENCE_BYTES) are written to
 * `references/<brief id>/` in this workbench's data folder, which it shares with its Agent, and the
 * Agent is told to pass each path with `--ref`. The handler writes and reads only those names,
 * through no link: the Agent writes the same folder, and a link it left there is refused.
 */
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Reference = { name: string; mimeType: string };
type Job = {
  id: string;
  sessionId: string;
  prompt: string;
  ratio: string;
  created: string;
  references?: Reference[];
  failure?: string;
  stopRequested?: boolean;
};
const ratios = new Set(["1:1", "16:9", "9:16", "4:3", "3:4"]);
const idPattern = /^[a-z\d-]{36}$/i;
/** As many reference images as `penguin tools t2i` takes. */
const MAX_REFERENCES = 8;
/** The largest reference image `penguin tools t2i` takes. */
const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
const referenceName = /^[1-8]\.(?:png|jpg|gif|webp)$/;

/** The image type and extension of the bytes, by their signature; undefined for anything else. */
function imageType(data: Uint8Array): { mimeType: string; ext: string } | undefined {
  const at = (bytes: number[], offset = 0) =>
    data.byteLength >= offset + bytes.length && bytes.every((b, i) => data[offset + i] === b);
  const text = (t: string) => [...t].map((c) => c.charCodeAt(0));
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { mimeType: "image/png", ext: "png" };
  if (at([0xff, 0xd8, 0xff])) return { mimeType: "image/jpeg", ext: "jpg" };
  if (at(text("GIF87a")) || at(text("GIF89a"))) return { mimeType: "image/gif", ext: "gif" };
  if (at(text("RIFF")) && at(text("WEBP"), 8)) return { mimeType: "image/webp", ext: "webp" };
  return undefined;
}

/** The decoded reference images of a brief, or the error code that refuses them. */
function referencesOf(value: unknown): { data: Buffer; mimeType: string; ext: string }[] | string {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_REFERENCES) return "invalidReferences";
  const decoded = [];
  for (const item of value as unknown[]) {
    const data = (item as { data?: unknown } | null)?.data;
    if (
      typeof data !== "string" ||
      data.length > Math.ceil(MAX_REFERENCE_BYTES / 3) * 4 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
    )
      return "invalidReferences";
    const bytes = Buffer.from(data, "base64");
    const type = imageType(bytes);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_REFERENCE_BYTES || type === undefined)
      return "invalidReferences";
    decoded.push({ data: bytes, ...type });
  }
  return decoded;
}

/** `dir/…segments`, each a real folder (created when asked), never a link; null when one is missing. */
async function folderAt(dir: string, segments: string[], create: boolean): Promise<string | null> {
  for (const segment of segments) {
    dir = path.join(dir, segment);
    if (create)
      await mkdir(dir).catch((e: { code?: string }) => {
        if (e.code !== "EEXIST") throw e;
      });
    const stat = await lstat(dir).catch(() => null);
    if (stat === null) return null;
    if (!stat.isDirectory()) throw new Error(`${dir} is a link or a file, not a folder`);
  }
  return dir;
}

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const referencesDir = (id: string, create = false) =>
          folderAt(host.dataPaths().dataDir, ["references", id], create);
        const all = (): Job[] => {
          const stored = host.getState() as { jobs?: Job[] } | null;
          return Array.isArray(stored?.jobs) ? stored.jobs : [];
        };
        // Starting or retrying in two windows must never create a second Session
        // for the same request, or overwrite another window's history.
        let pending: Promise<unknown> = Promise.resolve();
        function change<T>(operation: () => Promise<T>) {
          const result = pending.then(operation, operation);
          pending = result.catch(() => undefined);
          return result;
        }
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                if (req.method === "GET" && req.path === "/jobs") return { body: { jobs: all() } };
                if (req.method === "POST" && req.path === "/jobs") {
                  const body = (req.body ?? {}) as Partial<{
                    id: string;
                    prompt: string;
                    ratio: string;
                    lang: string;
                    references: unknown;
                  }>;
                  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
                  const { id, ratio } = body;
                  if (
                    !id ||
                    !idPattern.test(id) ||
                    !prompt ||
                    prompt.length > 6000 ||
                    !ratio ||
                    !ratios.has(ratio)
                  ) {
                    return { status: 400, body: { error: "invalidBrief" } };
                  }
                  const references = referencesOf(body.references);
                  if (typeof references === "string")
                    return { status: 400, body: { error: references } };
                  return change(async () => {
                    const existing = all().find((j) => j.id === id);
                    if (existing) return { body: { job: existing } };
                    const stored: Reference[] = [];
                    const paths: string[] = [];
                    if (references.length > 0) {
                      const dir = (await referencesDir(id, true))!;
                      for (const [index, ref] of references.entries()) {
                        const name = `${index + 1}.${ref.ext}`;
                        // What an earlier attempt left goes first; a link is removed, not followed.
                        await rm(path.join(dir, name), { force: true });
                        await writeFile(path.join(dir, name), ref.data, { flag: "wx" });
                        stored.push({ name, mimeType: ref.mimeType });
                        paths.push(path.join(dir, name));
                      }
                    }
                    let sessionId: string;
                    try {
                      ({ sessionId } = await host.createSession());
                    } catch (e) {
                      if (paths.length > 0)
                        await rm(path.dirname(paths[0]!), { recursive: true, force: true });
                      throw e;
                    }
                    const job: Job = {
                      id,
                      sessionId,
                      prompt,
                      ratio,
                      created: new Date().toISOString(),
                      ...(stored.length > 0 ? { references: stored } : {}),
                    };
                    await host.setState({ jobs: [job, ...all()] });
                    const language = body.lang === "zh" ? "Chinese" : "English";
                    // The run belongs to this Session: the CLI reads it from the Agent's environment,
                    // and Image Studio shows the images the Session's runs stored.
                    const instructions = [
                      "[use_skills]\nskills: multimodal-tools\n[/use_skills]\n",
                      "Generate one image with the Project's image model: run penguin tools t2i with the image brief as one literal argument, --aspect-ratio, --out image-studio and --json. Your response must describe the real tool result or its failure.",
                      `Aspect ratio: ${ratio}. Respond in ${language}.`,
                      ...(paths.length > 0
                        ? [
                            "Base the image on the reference images below: pass each path with its own --ref, in this order.",
                            "Reference images (JSON list of paths): " + JSON.stringify(paths),
                          ]
                        : []),
                      "Image brief (JSON string): " + JSON.stringify(prompt),
                    ].join("\n");
                    try {
                      await host.run(sessionId, [{ text: instructions }]);
                    } catch (e) {
                      job.failure = e instanceof Error ? e.message : String(e);
                      await host.setState({ jobs: all().map((j) => (j.id === id ? job : j)) });
                    }
                    return { body: { job } };
                  });
                }
                const reference = /^\/jobs\/([a-z\d-]{36})\/references\/([^/]+)$/i.exec(req.path);
                if (reference && req.method === "GET") {
                  const ref = all()
                    .find((j) => j.id === reference[1])
                    ?.references?.find((r) => r.name === reference[2]);
                  const dir =
                    ref && referenceName.test(ref.name) ? await referencesDir(reference[1]!) : null;
                  const file = dir ? path.join(dir, ref!.name) : null;
                  const stat = file ? await lstat(file).catch(() => null) : null;
                  if (!ref || !file || !stat?.isFile())
                    return { status: 404, body: { error: "notFound" } };
                  return {
                    headers: {
                      "content-type": ref.mimeType,
                      "cache-control": "private, no-store",
                      "x-content-type-options": "nosniff",
                    },
                    bytes: await readFile(file),
                  };
                }
                const match = /^\/jobs\/([a-z\d-]{36})(\/stop-requested)?$/i.exec(req.path);
                if (!match) return { status: 404, body: { error: "notFound" } };
                const job = all().find((j) => j.id === match[1]);
                if (!job) return { status: 404, body: { error: "notFound" } };
                if (req.method === "GET" && !match[2]) {
                  const session = job.failure
                    ? { status: "failed", text: "", error: job.failure }
                    : await host.sessionResult(job.sessionId);
                  return { body: { job, session } };
                }
                if (req.method === "POST" && match[2])
                  return change(async () => {
                    const jobs = all().map((j) =>
                      j.id === job.id ? { ...j, stopRequested: true } : j,
                    );
                    await host.setState({ jobs });
                    return { body: { ok: true } };
                  });
                return { status: 405, body: { error: "method" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;

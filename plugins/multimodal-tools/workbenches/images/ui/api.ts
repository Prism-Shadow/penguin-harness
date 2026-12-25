/** What the page asks the server for: the briefs, a Session's images, the Project's image model. */
import { toast } from "@prismshadow/penguin-kit";
import { S } from "./strings.js";

/** A model's mark as the app draws it. */
type Mark = { path: string; color: string | null };

export type Ratio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";
export type Job = {
  id: string;
  sessionId: string;
  prompt: string;
  ratio: Ratio;
  created: string;
  references?: { name: string; mimeType: string }[];
  failure?: string;
  stopRequested?: boolean;
};
export type Picture = { name: string; url: string };
export type Outcome = {
  pictures: Picture[];
  working: boolean;
  stopped: boolean;
  /** Why there is no picture, in the words of whoever failed. */
  reason: string;
};
export type ImageModel = { label: string; provider: string; mark?: Mark | null };
export type Setup =
  | { state: "ready"; model: ImageModel; takesReferences: boolean }
  | { state: "no-model" | "disabled" | "unavailable" };

type Ref = { provider: string; modelId: string };
type PageSdk = {
  apiBase: string;
  abortSession(sessionId: string): Promise<boolean>;
  openModelSettings(): Promise<void>;
  getChatModel(current: Ref): Promise<{ label: string; mark?: Mark | null } | null>;
};
/** An error whose message is a sentence for the person; any other's is for the console. */
export class Told extends Error {}
export function words(error: unknown): string {
  if (error instanceof Told) return error.message;
  console.error(error);
  return S.requestFailed;
}
export const say = (error: unknown) => void toast.error(words(error));

const PLUGIN = "@penguinharness/multimodal-tools";
const SDK_URL: string = "../sdk/workbench.js";
let connected: Promise<{ sdk: PageSdk; project: string; tools: string }> | undefined;
/** The page SDK, and this Project's routes under the API of the server the page came from. */
function connect() {
  connected ??= (import(SDK_URL) as Promise<PageSdk>).then((sdk) => {
    const prefix = sdk.apiBase + "/projects/";
    if (!location.pathname.startsWith(prefix)) throw new Told(S.unavailable);
    const project = prefix + location.pathname.slice(prefix.length).split("/")[0];
    return { sdk, project, tools: project + "/multimodal-tools" };
  });
  connected.catch(() => (connected = undefined));
  return connected;
}

async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    ...(body
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Told(payload?.error?.message || S.requestFailed);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

export const readJobs = () => request<{ jobs: Job[] }>("../api/jobs").then(({ jobs }) => jobs);
export const startJob = (brief: object) =>
  request<{ job: Job }>("../api/jobs", "POST", brief).then(({ job }) => job);
export const referenceUrl = (job: Job, name: string) =>
  "../api/jobs/" + job.id + "/references/" + encodeURIComponent(name);

/** A picture the server has, as a file the message box can hold. */
export async function readFile(url: string, index: number): Promise<File> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Told(S.referenceMissing);
  const blob = await res.blob();
  return new File([blob], S.reference(index + 1), { type: blob.type });
}
/** A reference image as the brief sends it: its bytes in base64. */
export async function encode(file: File): Promise<{ data: string }> {
  const reader = new FileReader();
  const url = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Told(S.referenceMissing));
    reader.readAsDataURL(file);
  });
  return { data: url.slice(url.indexOf(",") + 1) };
}

type Run = { id: string; operation: string; status: string; error?: string };
const sessionPath = (tools: string, job: Job) =>
  tools + "/sessions/" + encodeURIComponent(job.sessionId);

async function readPictures(tools: string, job: Job): Promise<Picture[]> {
  const { files } = await request<{
    files: { name: string; operation: string; mimeType: string }[];
  }>(sessionPath(tools, job) + "/files");
  return files
    .filter(
      (f) => f.operation === "t2i" && /^image\/(?:png|jpe?g|webp|gif|avif)$/i.test(f.mimeType),
    )
    .map(({ name }) => ({
      name,
      url: sessionPath(tools, job) + "/files/" + encodeURIComponent(name),
    }));
}

/** The first picture of a brief, for the list of what was made; null where there is none. */
export async function readFirstPicture(job: Job): Promise<string | null> {
  const { tools } = await connect();
  return (await readPictures(tools, job))[0]?.url ?? null;
}

/** What came of a brief so far. */
export async function readOutcome(job: Job): Promise<Outcome> {
  const { tools } = await connect();
  const [answer, { runs }, pictures] = await Promise.all([
    request<{ session: { status: string; text?: string; error?: string }; job: Job }>(
      "../api/jobs/" + job.id,
    ),
    request<{ runs: Run[] }>(sessionPath(tools, job) + "/runs"),
    readPictures(tools, job),
  ]);
  const made = runs.filter((r) => r.operation === "t2i");
  const working = answer.session.status === "running" || made.some((r) => r.status === "running");
  return {
    pictures,
    working,
    stopped: answer.job.stopRequested === true || made.some((r) => r.status === "cancelled"),
    reason:
      made.find((r) => r.status === "failed")?.error ||
      answer.session.error ||
      answer.session.text ||
      "",
  };
}

/** Ends a brief's work: its Session first, so that it cannot start another run meanwhile. */
export async function stopJob(job: Job): Promise<void> {
  const { sdk, tools } = await connect();
  const interrupted = await sdk.abortSession(job.sessionId).catch(() => {
    throw new Told(S.requestFailed);
  });
  const { runs } = await request<{ runs: Run[] }>(sessionPath(tools, job) + "/runs");
  const active = runs.filter((r) => r.operation === "t2i" && r.status === "running");
  await Promise.all(
    active.map((r) => request(tools + "/runs/" + encodeURIComponent(r.id), "DELETE")),
  );
  if (interrupted || active.length)
    await request("../api/jobs/" + job.id + "/stop-requested", "POST", {});
}

/** The model the Project makes images with, and whether it takes reference images. */
export async function readSetup(): Promise<Setup> {
  try {
    const { sdk, project } = await connect();
    const { bindings } = await request<{
      bindings: { key: string; package: string; model: Ref | null }[];
    }>(project + "/models/tool-bindings");
    // Listed only while the multimodal tools plugin is on in this Project.
    const binding = bindings.find((b) => b.key === "t2i" && b.package === PLUGIN);
    if (!binding) return { state: "disabled" };
    const ref = binding.model;
    if (!ref) return { state: "no-model" };
    const [{ models }, shown] = await Promise.all([
      request<{ models: (Ref & { vision?: boolean })[] }>(project + "/models").catch(() => ({
        models: [],
      })),
      sdk.getChatModel(ref).catch(() => null),
    ]);
    const row = models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId);
    return {
      state: "ready",
      model: {
        label: shown?.label ?? ref.modelId,
        provider: ref.provider,
        ...(shown?.mark !== undefined && { mark: shown.mark }),
      },
      takesReferences: row?.vision !== false,
    };
  } catch (error) {
    console.error(error);
    return { state: "unavailable" };
  }
}

export const openModels = () => connect().then(({ sdk }) => sdk.openModelSettings());
export const openPlugins = () =>
  window.parent.postMessage({ type: "penguin:navigate", to: "/plugins" }, location.origin);

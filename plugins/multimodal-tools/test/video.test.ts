/**
 * - Listing a bound video model and correcting its unsupported settings incurs no generation.
 *   The corrected request sends the original reference exactly once.
 * - With no output options, the provider chooses its defaults.
 * - A different route can use an image-shaped ratio, and an unknown model keeps generic validation.
 * - A provider failure identifies safe fields without echoing its body or retrying the request.
 */
import { rm } from "node:fs/promises";
import { UnsupportedParameterError, UpstreamError } from "@prismshadow/mmsp";
import { expect, it, onTestFinished } from "vitest";
import { Tools, type OperationView } from "../src/tools.js";
import { answer, bindings, modelTable, PNG, runCli, scriptedModel, tempRoot } from "./helpers.js";

const caller = { userId: "member", isAdmin: false, projectId: "studio", sessionId: "session" };
const omni = "gemini-omni-1.2-flash";
const video = answer([
  { type: "inline_data.done", mime_type: "video/mp4", data: Buffer.from("mp4") },
]);

async function setup(modelId: string, clientType?: string, reply = () => video) {
  const root = await tempRoot();
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const model = { provider: "studio", modelId };
  const requests = scriptedModel(reply);
  const tools = new Tools({
    root,
    requests,
    bindings: bindings({ t2v: model }),
    models: modelTable([{ ...model, clientType }]),
  });
  const run = (...args: string[]) =>
    runCli(tools, ["tools", "t2v", "A bird taking flight", ...args], caller, {
      "bird.png": { name: "bird.png", data: PNG },
    });
  const options = async () => {
    const list = await runCli(tools, ["tools", "list", "--json"], caller);
    const rows = JSON.parse(list.stdout) as OperationView[];
    return rows.find((row) => row.operation === "t2v")!.videoOptions;
  };
  return { requests, run, options };
}

it.each([
  [omni, undefined],
  [omni, "mmsp"],
  ["models/gemini-omni-1.1-flash", "google-official"],
] as const)("lists and enforces %s options on %s before creating a video", async (id, client) => {
  const { run, requests, options } = await setup(id, client);
  const limits = await options();
  expect(limits?.aspectRatios).toEqual(["9:16", "16:9"]);
  expect(limits?.resolutions).toContain("720p");
  expect(limits?.durationSeconds).toEqual({ min: 3, max: 15 });
  const input = ["--ref", "bird.png", "--resolution", "720p", "--duration", "6"];
  const refused = await run(...input, "--aspect-ratio", "3:4", "--detach");
  expect(refused.exitCode).toBe(2);
  expect(refused.stderr).toContain(id);
  expect(refused.stderr).toMatch(/--aspect-ratio.*3:4.*9:16.*16:9/);
  expect(refused.stdout).toBe("");
  expect(requests.received).toHaveLength(0);

  const corrected = await run(...input, "--aspect-ratio", "9:16");
  expect(corrected.exitCode, corrected.stderr).toBe(0);
  expect(corrected.files).toHaveLength(1);
  expect(requests.received).toHaveLength(1);
  const { config, messages } = requests.received[0]!.request;
  expect(config).toEqual({
    video_config: { aspect_ratio: "9:16", resolution: "720p", duration: 6 },
  });
  expect(messages[0]!.content_items[1]).toMatchObject({ type: "inline_data.done", data: PNG });
});

it("keeps the provider defaults with a reference and accepts both duration boundaries", async () => {
  const { run, requests } = await setup(omni);
  await run("--ref", "bird.png");
  await run("--aspect-ratio", "16:9", "--duration", "3");
  await run("--duration", "15");
  expect(requests.received.map((r) => r.request.config)).toEqual([
    {},
    { video_config: { aspect_ratio: "16:9", duration: 3 } },
    { video_config: { duration: 15 } },
  ]);
});

it("keeps DashScope's 3:4 option and refuses its unsupported resolution", async () => {
  const { run, requests } = await setup("video", "dashscope-video");
  const bad = await run("--resolution", "4K");
  expect(bad.stderr).toMatch(/--resolution.*4K.*1080p/);
  await run("--aspect-ratio", "3:4");
  expect(requests.received.map((r) => r.request.config)).toEqual([
    { video_config: { aspect_ratio: "3:4" } },
  ]);
});

it.each([
  ["gemini-omni-2.0-flash", "google-official"],
  [omni, "openai-chat"],
])(
  "preserves generic validation for %s on %s without promising model support",
  async (id, client) => {
    const { run, requests, options } = await setup(id, client);
    expect(await options()).toBeUndefined();
    expect((await run("--duration", "121")).exitCode).toBe(2);
    expect((await run("--aspect-ratio", "3:4", "--duration", "16")).exitCode).toBe(0);
    expect(requests.received).toHaveLength(1);
  },
);

it.each([
  [
    new UnsupportedParameterError({
      client: "Video",
      parameter: "video_config.aspect_ratio",
      message: "private",
    }),
    "--aspect-ratio",
  ],
  [
    new UpstreamError({
      client: "MmspClient",
      status: null,
      errorType: "UnsupportedParameterError",
      error: { parameter: "video_config.duration" },
      message: "private",
    }),
    "--duration",
  ],
  [
    Object.assign(new Error("private"), {
      status: 400,
      error: { param: "response_format.resolution" },
    }),
    "--resolution",
  ],
  [Object.assign(new Error("private"), { status: 400, error: { param: "private" } }), "HTTP 400"],
  [Object.assign(new Error("private"), { status: 400 }), "HTTP 400"],
] as const)("reports safe guidance for failure %# without retrying", async (err, hint) => {
  const { run, requests } = await setup(omni, "mmsp", () => {
    throw err;
  });
  const failed = await run("--json");
  expect(failed.exitCode).toBe(1);
  expect(failed.stderr).toContain(hint);
  expect(failed.stderr).toContain("penguin tools list");
  expect(failed.stdout + failed.stderr).not.toContain("private");
  expect(requests.received).toHaveLength(1);
});

/**
 * Retried briefs create one Session. A different brief gets its own result, including failures. A
 * brief's reference images are kept in the workbench's data folder, their paths handed to the
 * Agent, and served back to the page; a file that is not an image is refused before any Session.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import workbench from "../workbenches/images/index";
it("isolates briefs, persists a rejected run and deduplicates a retried submission", async () => {
  let state: unknown;
  const host = {
    getState: () => state,
    setState: async (next: unknown) => {
      state = structuredClone(next);
    },
    createSession: vi
      .fn()
      .mockResolvedValueOnce({ sessionId: "first" })
      .mockResolvedValueOnce({ sessionId: "second" }),
    run: vi
      .fn()
      .mockResolvedValueOnce({ sessionId: "first", queued: false })
      .mockRejectedValueOnce(new Error("model unavailable")),
    sessionResult: vi.fn().mockResolvedValue({ status: "completed", text: "Done", error: null }),
  };
  const { handle } = workbench.modules.Workbench.create({ use: { host } } as never).api.main;
  const a = { id: crypto.randomUUID(), prompt: "draw a small desk", ratio: "4:3", lang: "en" };
  const b = { ...a, id: crypto.randomUUID(), prompt: "another picture" };
  await Promise.all([
    handle({ method: "POST", path: "/jobs", body: a } as never),
    handle({ method: "POST", path: "/jobs", body: a } as never),
  ]);
  await handle({ method: "POST", path: "/jobs", body: b } as never);
  expect(host.createSession).toHaveBeenCalledTimes(2);
  expect(host.run.mock.calls[0]?.[1][0].text).toMatch(
    /^\[use_skills\]\nskills: multimodal-tools\n\[\/use_skills\]\n\n/,
  );
  expect(host.run.mock.calls[0]?.[1][0].text).toContain("penguin tools t2i");
  expect(host.run.mock.calls[0]?.[1][0].text).toContain("--json");
  expect(host.run.mock.calls[0]?.[0]).toBe("first");
  expect(host.run.mock.calls[1]?.[0]).toBe("second");
  expect((await handle({ method: "GET", path: "/jobs/" + b.id } as never)).body).toMatchObject({
    job: { sessionId: "second" },
    session: { status: "failed", error: "model unavailable" },
  });
  expect((await handle({ method: "GET", path: "/jobs/" + a.id } as never)).body).toMatchObject({
    job: { sessionId: "first" },
    session: { status: "completed" },
  });
  expect(host.sessionResult).toHaveBeenCalledWith("first");
});

it("keeps a brief's reference images in the data folder, hands their paths to the Agent and serves them back", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "image-studio-"));
  try {
    let state: unknown;
    const host = {
      getState: () => state,
      setState: async (next: unknown) => {
        state = structuredClone(next);
      },
      dataPaths: () => ({ dataDir, cacheDir: dataDir, stateDir: dataDir }),
      createSession: vi.fn().mockResolvedValue({ sessionId: "first" }),
      run: vi.fn().mockResolvedValue({ sessionId: "first", queued: false }),
      sessionResult: vi.fn(),
    };
    const { handle } = workbench.modules.Workbench.create({ use: { host } } as never).api.main;
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const brief = { id: crypto.randomUUID(), prompt: "the same mug in blue", ratio: "1:1" };

    const refused = await handle({
      method: "POST",
      path: "/jobs",
      body: { ...brief, references: [{ data: Buffer.from("not an image").toString("base64") }] },
    } as never);
    expect(refused).toMatchObject({ status: 400, body: { error: "invalidReferences" } });
    expect(host.createSession).not.toHaveBeenCalled();

    const started = await handle({
      method: "POST",
      path: "/jobs",
      body: { ...brief, references: [{ data: png.toString("base64") }] },
    } as never);
    expect(started.body).toMatchObject({
      job: { references: [{ name: "1.png", mimeType: "image/png" }] },
    });
    const stored = path.join(dataDir, "references", brief.id, "1.png");
    expect(await readFile(stored)).toEqual(png);
    const instructions = host.run.mock.calls[0]?.[1][0].text as string;
    expect(instructions).toContain("--ref");
    expect(instructions).toContain(JSON.stringify([stored]));

    const served = await handle({
      method: "GET",
      path: `/jobs/${brief.id}/references/1.png`,
    } as never);
    expect(served.headers).toMatchObject({ "content-type": "image/png" });
    expect(Buffer.from(served.bytes!)).toEqual(png);
    const unknown = await handle({
      method: "GET",
      path: `/jobs/${brief.id}/references/2.png`,
    } as never);
    expect(unknown.status).toBe(404);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

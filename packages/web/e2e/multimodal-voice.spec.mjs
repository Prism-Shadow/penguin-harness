/**
 * The Web App over the multimodal tools plugin (manual: not in CI's list; run with run.sh).
 *
 * - A tool model's dialog binds it to an operation through the platform's bindings; its card
 *   then marks it, and Project settings shows it in that operation's picker.
 * - Dictation records 16 kHz PCM WAV, sends it to the plugin's speech recognition, and lands the
 *   text in the composer while Send keeps its place.
 * - Reading a reply aloud plays the audio the plugin answers with, and stops on a second press.
 *
 * Nothing reaches a model provider: the chat model is the mock LLM, and the plugin's speech
 * routes either receive controlled browser responses or call the local ASR fixture.
 */
import { once } from "node:events";
import { createServer } from "node:http";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const CHAT = { provider: "custom", modelId: "claude-4-8" };
const ARGON = { provider: "penguin-go", modelId: "gemini-4-argon" };
const ASR = { provider: "deepseek", modelId: "deepseek-asr" };
const TTS = { provider: "deepseek", modelId: "deepseek-tts" };

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

// Keep Chromium's real permission and device lifecycle. Feed a known signal into the
// resulting stream so encoder headers and the device's periodic test beep are unambiguous.
async function microphoneSignal(page, amplitude) {
  await page.addInitScript((amplitude) => {
    const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const original = await acquire(constraints);
      const ctx = new AudioContext();
      await ctx.resume();
      const source = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = amplitude;
      const destination = ctx.createMediaStreamDestination();
      source.connect(gain).connect(destination);
      source.start();
      const track = destination.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => {
        stop();
        original.getTracks().forEach((t) => t.stop());
        void ctx.close();
      };
      return destination.stream;
    };
  }, amplitude);
}

/** A second of a quiet tone as 16 kHz PCM WAV: what the read-aloud route answers with here. */
function toneWav() {
  const rate = 16000;
  const samples = rate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 3000), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/**
 * The admin's Project (only an admin turns a server plugin on) with the multimodal tools plugin
 * on, its table plus the mock chat model, and DeepSeek's speech models keyed.
 */
async function seed(page, asrEndpoint, chatModel = CHAT) {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  // The page of an earlier test closed on the message it had just sent. The account's draft may
  // still say that it is on its way, and New chat would go on to that conversation.
  const { drafts } = await (await page.request.get(`${BASE}/api/me/drafts`)).json();
  for (const key of Object.keys(drafts)) {
    const data = { drafts: { [key]: null } };
    const cleared = await page.request.patch(`${BASE}/api/me/drafts`, { data });
    expect(cleared.ok(), await cleared.text()).toBeTruthy();
  }
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = projects[0].projectId;
  const api = `${BASE}/api/projects/${project}`;
  const installed = await page.request.post(`${api}/plugins/installed`, {
    data: { specifier: "@penguinharness/multimodal-tools" },
  });
  expect(installed.ok(), await installed.text()).toBeTruthy();
  const current = await (await page.request.get(`${api}/models`)).json();
  const rows = current.models.map((m) => {
    const entry = { provider: m.provider, modelId: m.modelId };
    for (const key of ["displayName", "contextWindow", "clientType", "vision", "pricing"])
      if (m[key] !== undefined) entry[key] = m[key];
    if (m.provider === "deepseek") entry.apiKey = "sk-local-test";
    return entry;
  });
  // Another spec of the run may have written a table of its own over the Project's.
  if (!rows.some((r) => r.provider === ARGON.provider && r.modelId === ARGON.modelId))
    rows.push({ ...ARGON });
  for (const ref of [ASR, TTS])
    if (!rows.some((r) => r.provider === ref.provider && r.modelId === ref.modelId))
      rows.push({ ...ref, apiKey: "sk-local-test" });
  if (asrEndpoint)
    rows.find((r) => r.provider === ASR.provider && r.modelId === ASR.modelId).baseUrl =
      asrEndpoint;
  // An earlier test of the run may have added it already: the table holds one row per pair.
  const chat = rows.findIndex((r) => r.provider === CHAT.provider && r.modelId === CHAT.modelId);
  const chatRow = { ...CHAT, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 };
  if (chat === -1) rows.push(chatRow);
  else rows[chat] = chatRow;
  if (chatModel === ARGON) {
    const argon = rows.find((r) => r.provider === ARGON.provider && r.modelId === ARGON.modelId);
    argon.apiKey = "sk-mock-argon";
  }
  const put = await page.request.put(`${api}/models`, {
    data: { defaultModel: chatModel, models: rows },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const { bindings } = await (await page.request.get(`${api}/models/tool-bindings`)).json();
  expect(bindings.map((b) => b.key)).toEqual(expect.arrayContaining(["s2t", "t2s", "t2t"]));
  return { project, api };
}

async function sessionIds(page, api) {
  const response = await page.request.get(api + "/agents/default_agent/sessions");
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).sessions.map((session) => session.sessionId);
}

async function bind(page, api, key, model) {
  const res = await page.request.patch(`${api}/models/tool-bindings`, { data: { key, model } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

test("a tool model's dialog binds it; its row marks it and Project settings shows it", async ({
  page,
}) => {
  const { api } = await seed(page);
  await bind(page, api, "s2t", null);
  await page.goto(`${BASE}/models`);
  await page.getByRole("searchbox").first().fill("DeepSeek ASR");
  const row = page.locator(`[data-model="${ASR.provider}/${ASR.modelId}"]`);
  await expect(row.getByText("In use", { exact: true })).toHaveCount(0);
  await row.getByRole("button", { name: "DeepSeek ASR", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "DeepSeek ASR", exact: true });
  await dialog.getByRole("button", { name: "Use model", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Use model", exact: true })
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect
    .poll(async () => {
      const { bindings } = await (await page.request.get(`${api}/models/tool-bindings`)).json();
      return bindings.find((b) => b.key === "s2t").model;
    })
    .toEqual(ASR);
  await page.keyboard.press("Escape");
  await row.getByText("In use", { exact: true }).hover();
  await expect(page.locator('[data-slot="tooltip-content"]')).toContainText(/Speech recognition/);

  await page.goto(`${BASE}/models?projectSettings=multimodal`);
  const settings = page.getByRole("dialog");
  await expect(settings.getByText("Image understanding", { exact: true })).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "DeepSeek ASR, Speech recognition", exact: true }),
  ).toBeVisible();
});

test("The model library displays chat audio support without an editable switch", async ({
  page,
}) => {
  await seed(page);
  await page.goto(`${BASE}/models`);
  await page.getByRole("searchbox").first().fill("Gemini 4 Argon");
  const row = page.locator(`[data-model="${ARGON.provider}/${ARGON.modelId}"]`);
  await expect(row.getByText("Audio", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Gemini 4 Argon", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Gemini 4 Argon", exact: true });
  // Its facts under the name; the folded details have a price for audio, too.
  const facts = dialog.locator('[data-slot="meta-line-item"]');
  await expect(facts.filter({ hasText: /^Vision$/ })).toBeVisible();
  await expect(facts.filter({ hasText: /^Audio$/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Details" }).click();
  await expect(dialog.getByText("Max output tokens", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("switch", { name: "Audio input" })).toHaveCount(0);
  await expect(dialog.getByRole("switch", { name: "Vision support" })).toHaveCount(0);
});

test("Recording and file hints explain when the model cannot take audio", async ({ page }) => {
  await seed(page);
  await page.goto(`${BASE}/chat/new`);
  await page.getByRole("button", { name: "More input options" }).click();
  const upload = page.getByRole("menuitemcheckbox", { name: /^Upload file/ });
  const record = page.getByRole("menuitemcheckbox", { name: /^Record audio/ });
  await expect(upload).not.toHaveAttribute("aria-disabled", "true");
  await expect(record).toHaveAttribute("aria-disabled", "true");
  await expect(record).toContainText("The current model does not support audio");

  const [picker] = await Promise.all([page.waitForEvent("filechooser"), upload.click()]);
  await picker.setFiles({ name: "sample.wav", mimeType: "audio/wav", buffer: toneWav() });
  const hint = page.getByText("This model does not support audio input.", { exact: false });
  await expect(hint).toContainText("as a file");
  await page.getByRole("button", { name: "Remove file sample.wav" }).click();
  await expect(hint).not.toBeVisible();
});

test("A recording can be heard, cancelled and kept, and only the chosen clips are sent", async ({
  page,
}) => {
  await microphoneSignal(page, 0.2);
  const { api } = await seed(page, undefined, ARGON);
  await bind(page, api, "s2t", ASR);
  const speech = [];
  const tasks = [];
  const socket = await watchSocket(page);
  socket.onCall(({ method, path, body }) => {
    if (method !== "POST") return;
    if (path.endsWith("/multimodal-tools/s2t/run")) speech.push(path);
    if (path.endsWith("/tasks")) tasks.push(body.input);
  });
  page.on("request", (request) => {
    if (request.url().includes("/multimodal-tools/s2t/run")) speech.push(request.url());
  });
  await page.goto(`${BASE}/chat/new`);
  const more = page.getByRole("button", { name: "More input options" });
  const record = page.getByRole("menuitemcheckbox", { name: /^Record audio/ });
  const send = page.getByRole("button", { name: "Send", exact: true });
  const composer = page.locator('[data-slot="composer"]');
  await composer.locator("textarea").fill("Compare these clips");
  await more.click();
  await record.click();
  await page.getByRole("meter").first().waitFor();
  await expect(send).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Dictate", exact: true })).toBeVisible();
  await expect(composer.locator("audio")).toHaveCount(0);
  await expect(composer.locator("textarea")).toHaveValue("Compare these clips");

  await more.click();
  await record.click();
  await page.getByRole("meter").first().waitFor();
  await page.waitForTimeout(300); // Collect multiple PCM blocks before finishing.
  await page.getByRole("button", { name: "Finish recording" }).click();
  await expect(composer.getByText(/^recording-\d{6}\.wav$/)).toBeVisible();
  await expect(composer.locator("audio")).toHaveCount(1);
  const play = composer.getByRole("button", { name: /^Play recording-/ });
  await play.click();
  await expect
    .poll(() => composer.locator("audio").evaluate((audio) => audio.currentTime))
    .toBeGreaterThan(0);
  const upload = async (name) => {
    await more.click();
    const [picker] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("menuitemcheckbox", { name: /^Upload file/ }).click(),
    ]);
    await picker.setFiles({ name, mimeType: "audio/x-wav", buffer: toneWav() });
  };
  await upload("discard.wav");
  await composer.getByRole("button", { name: "Remove file discard.wav" }).click();
  await upload("reference.wav");
  await expect(composer.locator("audio")).toHaveCount(2);
  // What was said when the page is left, and when it is loaded again, stays in the box.
  await more.click();
  await record.click();
  await page.getByRole("meter").first().waitFor();
  await page.waitForTimeout(300);
  // Any page of the sidebar: an app such as Models has a row there only while it is open.
  await page.getByRole("link", { name: "Agents", exact: true }).click();
  // The chat stays behind the next page, out of sight. Once that page stands, the recording has
  // ended; back sooner than that, it goes on.
  await expect(composer).toBeHidden();
  await expect(composer.locator("audio")).toHaveCount(3);
  await page.goBack();
  await expect(composer.locator("audio")).toHaveCount(3);
  await page.reload();
  await expect(composer.locator("audio")).toHaveCount(3);
  await composer
    .getByRole("button", { name: /^Remove file recording-/ })
    .last()
    .click();
  await expect(composer.locator("audio")).toHaveCount(2);
  expect(tasks).toHaveLength(0);
  await send.click();
  await expect(page).toHaveURL(/\/chat\/(?!new)[^/]+$/);
  const sent = page.locator('[data-slot="attachment"] audio[src*="/scratchpad/"]');
  await expect(sent).toHaveCount(2);
  await expect
    .poll(() => sent.evaluateAll((clips) => clips.every((clip) => clip.duration > 0)))
    .toBe(true);
  await expect(page.getByText("Received 2 WAV clips.", { exact: true })).toBeVisible();
  expect(speech).toHaveLength(0);
  expect(tasks).toHaveLength(1);
  const parts = tasks[0];
  expect(parts.map((part) => part.type)).toEqual(["text", "audio", "audio"]);
  expect(parts[1].dataUrl).toMatch(/^data:audio\/wav;base64,/);
  const wav = Buffer.from(parts[1].dataUrl.split(",")[1], "base64");
  expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
  expect(wav.readUInt32LE(24)).toBe(16000);
  expect(wav.length).toBeGreaterThan(44);
  expect(parts[2].dataUrl).toBe(`data:audio/wav;base64,${toneWav().toString("base64")}`);
});

for (const recorder of ["PCM", "MediaRecorder"]) {
  test.describe(recorder, () => {
    test.beforeEach(async ({ page }) => {
      if (recorder === "MediaRecorder")
        await page.addInitScript(() =>
          Object.defineProperty(window, "AudioWorkletNode", { value: undefined }),
        );
    });
    test("a short, quiet sound reaches recognition and Send submits the transcript once", async ({
      page,
    }) => {
      await microphoneSignal(page, 2 / 32768);
      const { api } = await seed(page);
      const polish = await page.request.patch(api + "/multimodal-tools/voice-polish/settings", {
        data: { enabled: false },
      });
      expect(polish.ok(), await polish.text()).toBeTruthy();
      await bind(page, api, "s2t", ASR);
      const initialSessions = await sessionIds(page, api);
      const uploads = [];
      await page.route("**/multimodal-tools/s2t/run", async (route) => {
        const body = route.request().postDataJSON();
        uploads.push(body.audio);
        await route.fulfill({
          json: {
            id: "00000000-0000-4000-8000-000000000001",
            operation: "s2t",
            model: ASR,
            createdAt: new Date().toISOString(),
            status: "completed",
            text: "Summarize the meeting",
            files: [],
          },
        });
      });
      await page.goto(`${BASE}/chat/new`);
      const mic = page.getByRole("button", { name: "Dictate", exact: true });
      await mic.waitFor();
      await page.locator('[data-slot="composer"] textarea').fill("");
      const send = page.getByRole("button", { name: "Send", exact: true });
      const before = await send.boundingBox();
      await mic.click();
      await page.getByRole("meter").first().waitFor();
      await page.waitForTimeout(180); // Capture more than one PCM block of this very quiet tone.
      expect(await send.boundingBox()).toEqual(before);
      await expect(send).toBeDisabled();
      await page.getByRole("button", { name: "Finish recording" }).click();
      await expect(page.locator("textarea").first()).toHaveValue("Summarize the meeting");
      expect(uploads).toHaveLength(1);
      const audio = Buffer.from(uploads[0].data, "base64");
      if (recorder === "PCM") {
        const payload = audio.subarray(44);
        const levels = Array.from({ length: payload.length / 2 }, (_, i) =>
          Math.abs(payload.readInt16LE(i * 2)),
        );
        expect(levels.some((level) => level > 0)).toBe(true);
        expect(levels.every((level) => level <= 3)).toBe(true);
        expect(uploads[0].mimeType).toBe("audio/wav");
        expect(audio.toString("ascii", 8, 12)).toBe("WAVE");
      } else {
        expect(uploads[0].mimeType).toBe("audio/webm");
        expect(audio.length).toBeGreaterThan(0);
      }
      await send.click();
      await expect(page).toHaveURL(/\/chat\/(?!new)[^/]+$/);
      await expect
        .poll(async () => (await sessionIds(page, api)).length)
        .toBe(initialSessions.length + 1);
    });
    test("a silent microphone leaves an empty chat unsent and preserves an existing draft", async ({
      page,
    }) => {
      await microphoneSignal(page, 0);
      const { api } = await seed(page);
      await bind(page, api, "s2t", ASR);
      const speech = [];
      const initialSessions = await sessionIds(page, api);
      await page.route("**/multimodal-tools/s2t/run", async (route) => {
        speech.push(route.request());
        await route.fulfill({
          status: 502,
          json: { error: { code: "run_failed", message: "Speech endpoint failed" } },
        });
      });
      await page.goto(BASE + "/chat/new");
      const draft = page.locator('[data-slot="composer"] textarea');
      const send = page.getByRole("button", { name: "Send", exact: true });
      for (const text of ["", "Keep the slides draft"]) {
        await draft.fill(text);
        if (text) {
          await page.locator('input[type="file"]:not([accept])').setInputFiles({
            name: "agenda.txt",
            mimeType: "text/plain",
            buffer: Buffer.from("Meeting agenda"),
          });
        }
        await page.getByRole("button", { name: "Dictate", exact: true }).click();
        await page.getByRole("meter").first().waitFor();
        await page.waitForTimeout(180);
        await expect(send).toBeDisabled();
        await page.getByRole("button", { name: "Finish recording", exact: true }).click();
        await expect(
          page.getByText("No speech was recognized.", { exact: true }).last(),
        ).toBeVisible();
        await expect(draft).toHaveValue(text);
        if (text) await expect(page.getByText("agenda.txt", { exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Dictate", exact: true })).toBeVisible();
        if (!text) {
          await draft.press("Enter");
          await expect(send).toBeDisabled();
        }
        expect(await sessionIds(page, api)).toEqual(initialSessions);
        expect(speech).toHaveLength(0);
      }
      await send.click();
      await expect(page).toHaveURL(/\/chat\/(?!new)[^/]+$/);
      await expect
        .poll(async () => (await sessionIds(page, api)).length)
        .toBe(initialSessions.length + 1);
    });
  });
}

test("cancellation ignores a late transcript and a real recognition failure stays visible", async ({
  page,
}) => {
  await microphoneSignal(page, 0.1);
  let finish;
  let attempts = 0;
  const held = new Promise((resolve) => {
    finish = resolve;
  });
  const provider = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/tools/asr") {
      res.writeHead(404).end();
      return;
    }
    for await (const _chunk of req) {
      /* consume the multipart WAV */
    }
    const attempt = ++attempts;
    if (attempt === 1) await held;
    const answers = [
      { text: "Late transcript" },
      { text: "" },
      { text: "  " },
      {},
      { error: { message: "Unavailable" } },
    ];
    res.writeHead(attempt === 5 ? 503 : 200, {
      "content-type": "application/json",
      "x-should-retry": "false",
    });
    res.end(JSON.stringify({ duration_ms: 250, ...answers[attempt - 1] }));
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  try {
    const { api } = await seed(page, "http://127.0.0.1:" + provider.address().port);
    await bind(page, api, "s2t", ASR);
    await page.goto(BASE + "/chat/new");
    const draft = page.locator('[data-slot="composer"] textarea');
    await draft.fill("Keep my words");
    const dictate = page.getByRole("button", { name: "Dictate", exact: true });
    const record = async (twice = false) => {
      await dictate.click();
      await page.getByRole("meter").first().waitFor();
      await page.waitForTimeout(180);
      const finish = page.getByRole("button", { name: "Finish recording", exact: true });
      if (twice) await finish.dblclick();
      else await finish.click();
    };
    try {
      await record(true);
      await expect.poll(() => attempts).toBe(1);
      await page.keyboard.press("Escape");
      await expect(dictate).toBeEnabled();
    } finally {
      finish();
    }
    const reply = async () => {
      const response = page.waitForResponse((res) =>
        res.url().endsWith("/multimodal-tools/s2t/run"),
      );
      await record();
      return await response;
    };
    for (const text of ["", "  "]) {
      const response = await reply();
      expect(response.ok(), await response.text()).toBe(true);
      const run = await response.json();
      expect(run).toMatchObject({
        status: "completed",
        usage: { prompt_tokens: { text: 0, image: 0, audio: 1, video: 0, tool: 0 } },
      });
      expect(run.text ?? "").toBe(text);
      await expect(
        page.getByText("No speech was recognized.", { exact: true }).last(),
      ).toBeVisible();
      await expect(draft).toHaveValue("Keep my words");
    }
    const malformed = await reply();
    expect(malformed.status()).toBe(502);
    await expect(
      page.getByText("The model request failed. Check the selected model and its endpoint.", {
        exact: true,
      }),
    ).toBeVisible();
    const unavailable = await reply();
    expect(unavailable.status()).toBe(502);
    await expect(
      page.getByText("The model provider returned HTTP 503.", { exact: true }),
    ).toBeVisible();
    await expect(draft).toHaveValue("Keep my words");
    expect(attempts).toBe(5);
  } finally {
    finish();
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  }
});

test("a reply plays the audio the plugin answers with, and stops on a second press", async ({
  page,
}) => {
  const { project, api } = await seed(page);
  await bind(page, api, "t2s", TTS);
  const created = await page.request.post(`${api}/agents/default_agent/sessions`, {
    data: CHAT,
  });
  const sessionId = (await created.json()).session.sessionId;
  const audioPath = `/api/projects/${project}/multimodal-tools/sessions/${sessionId}/read-aloud/${"a".repeat(32)}.wav`;
  const reads = [];
  await page.route("**/multimodal-tools/read-aloud", async (route) => {
    reads.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        name: `${"a".repeat(32)}.wav`,
        mimeType: "audio/wav",
        bytes: 32044,
        url: audioPath,
        model: TTS,
      },
    });
  });
  await page.route(`**${audioPath}`, (route) =>
    route.fulfill({ body: toneWav(), contentType: "audio/wav" }),
  );
  await page.goto(`${BASE}/chat/${sessionId}`);
  const box = page.locator("textarea").first();
  await box.fill("Read this back");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const reply = page.getByText("Command finished; the result looks as expected.").first();
  await expect(reply).toBeVisible({ timeout: 30_000 });
  await box.fill("slow text test");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const later = page.getByText(/chunk-1 chunk-2 .*chunk-40/).last();
  await expect(later).toBeVisible({ timeout: 30_000 });
  await reply.hover();
  await page.getByRole("button", { name: "Read aloud" }).first().click();
  const stop = page.getByRole("button", { name: "Stop reading" }).first();
  await expect(stop).toBeVisible();
  // The control reads "Stop reading" from the press on; the request follows the binding's re-read.
  await expect.poll(() => reads.length).toBe(1);
  expect(reads[0].sessionId).toBe(sessionId);
  expect(reads[0].text).toMatch(/^Command finished; the result looks as expected\.\n\n/);
  expect(reads[0].text.trimEnd()).toMatch(/\| completed \| [^|]+ \|$/);
  await stop.click();
  const replay = page.getByRole("button", { name: "Read aloud" }).first();
  await expect(replay).toBeVisible();
  await replay.press("Enter");
  await expect(stop).toHaveAttribute("aria-pressed", "true");
  await stop.press("Enter");
  expect(reads).toHaveLength(1);
  await later.hover();
  await page.getByRole("button", { name: "Read aloud" }).last().click();
  await expect.poll(() => reads.length).toBe(2);
  expect(reads[1].text.trim()).toBe(
    Array.from({ length: 40 }, (_, i) => `chunk-${i + 1}`).join(" "),
  );
});

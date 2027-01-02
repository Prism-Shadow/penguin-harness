/**
 * Mock Anthropic Messages API (streaming SSE) for E2E.
 * Branches on request body:
 *  - the journeys (journey-*.spec): what the person writes in walks/*.mjs, and the Self-Evolution
 *    Workbench's own Evaluate and Optimize prompts -> tool_use(exec_command) running
 *    journey-agent.mjs, then a one-line reply; a question to an Agent that was taught -> what its
 *    system prompt says about it;
 *    "journey held reply" -> a reply held open until GET /journey/release
 *  - title request (prompt contains "concise title") -> short text
 *  - files-card probe ("files card test") -> text with two backtick paths (one real, one missing)
 *  - "files rewrite test <cmd>" -> tool_use(exec_command) running <cmd>, then a short final text
 *    (files-folders.spec: the Agent rewrites a file the Files panel has open)
 *  - subagent's own turns (its prompt is the only user text) -> tool_use(exec_command) first,
 *    then the report text once the tool_result is back — the tool call gives the child a real
 *    approval point (under always-ask it parks on a NESTED approval, which the subagents-panel
 *    e2e approves from the panel; under allow-all it auto-runs)
 *  - parent asked to delegate ("run a subagent") -> tool_use(run_subagent)
 *  - a repeat delegation later in the same conversation ("run another subagent", keyed on the
 *    LAST message so history can't shadow it) -> tool_use(run_subagent) again
 *  - "background server test" -> tool_use(exec_command) whose command outlives its yield
 *    window (processes.spec: the promoted background process shows in the session's
 *    process list and can be stopped from there)
 *  - "background exit test" -> tool_use(exec_command) whose command outlives the yield
 *    window but exits on its own shortly after (processes.spec: the exited row can be
 *    removed from the process list)
 *  - "background pair test" -> two tool_use(exec_command) in one turn: one that stays up and
 *    one with a long command line that exits shortly after its yield window (processes.spec:
 *    "clear exited" removes only the exited row; hovering the long command shows it whole)
 *  - "slow stream test" -> tool_use(exec_command) with a command that prints one line
 *    every 200ms for ~8s (reload-midstream.spec reloads while its output streams)
 *  - "slow text test" -> a long text streamed one delta every 200ms for ~8s
 *    (reload-midstream.spec reloads while the TEXT streams)
 *  - "scroll bounce test" -> a three-line paragraph every 50ms for ~4s, for every request of
 *    that conversation (scroll-follow-bounce.spec wheels up while each reply streams)
 *  - "held summary test" -> every message is answered "Answer to: <message>", and the request
 *    for a compaction summary stays open until POST /release-summary
 *    (queue-while-compacting.spec sends messages while the compaction is under way)
 *  - "sticky rows test" -> thinking + three tool_use(exec_command) printing long runs of numbers
 *    (sticky-rows.spec scrolls an open output under the pinned group head and tool row)
 *  - last message has tool_result -> final text (turn 2)
 *  - otherwise (first user turn) -> thinking + text + tool_use(exec_command)
 *
 * It is the image model too: POST /v1/images/generations and /v1/images/edits, the OpenAI Images
 * API, answer with the pictures of journey-pictures.mjs, and GET /v1/images says how many it drew.
 */
import http from "node:http";
import { fileURLToPath } from "node:url";
import { NIGHT, SUNRISE, pngSize } from "./journey-pictures.mjs";
import { CHORE } from "./walks/browser-operations.mjs";
import { SAY } from "./walks/robots.mjs";

/** The run_subagent prompt; also the marker the mock uses to detect "this is the child session's own request". */
const SUBAGENT_PROMPT = "Count the TODO items in the repository";
/** The long tail of the "background pair test" exited command (processes.spec hovers the row and expects this whole line in the tooltip). */
const PAIR_LONG_ECHO =
  "the-exited-process-whose-command-line-runs-far-past-the-width-of-its-row-in-the-details-card";
/** Background-subagent FAILURE prompt: the child session's every request is rejected 400, so its run fails after the retry ladder. */
const SUBAGENT_FAIL_PROMPT = "Fail the TODO count on purpose";

const PORT = Number(process.env.MOCK_PORT || 8931);

/** Count of non-replay requests seen in the "bad stream" conversation: the 1st is cut off (malformed), later ones are retries that get a full tool call. */
let malformedTurns = 0;

/** Count of requests seen in the "quota retry" conversation: the first 5 are rejected 403 (insufficient_user_quota), the 6th streams normally. */
let quotaTurns = 0;

/** Answers the compaction requests the "held summary test" conversations are waiting on. */
let heldSummaries = [];

function sse(res, event, data) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function messageStart(res, msgCount = 1) {
  sse(res, "message_start", {
    type: "message_start",
    message: {
      id: "msg_mock",
      type: "message",
      role: "assistant",
      model: "claude-4-8",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      // Usage grows with context length (as real providers do): more messages in the request
      // means a larger prompt. If the mock reported a fixed value, the compaction threshold
      // would either be hit on the very first request or never be hit at all, and it wouldn't
      // drop back down after compaction — this would make it impossible to reproduce the
      // "compaction only triggers at round end" timing, and would send the engine into an
      // infinite compaction loop.
      usage: {
        input_tokens: 40,
        output_tokens: 0,
        cache_read_input_tokens: 40 * msgCount,
        cache_creation_input_tokens: 10,
      },
    },
  });
}
function messageStop(res, stopReason, outputTokens) {
  sse(res, "message_delta", {
    type: "message_delta",
    delta: { stop_reason: stopReason, stop_sequence: null },
    usage: { output_tokens: outputTokens },
  });
  sse(res, "message_stop", { type: "message_stop" });
  res.end();
}

function block(res, index, start, deltas, extra) {
  sse(res, "content_block_start", { type: "content_block_start", index, content_block: start });
  for (const d of deltas)
    sse(res, "content_block_delta", { type: "content_block_delta", index, delta: d });
  if (extra) sse(res, "content_block_delta", { type: "content_block_delta", index, delta: extra });
  sse(res, "content_block_stop", { type: "content_block_stop", index });
}

let imagesDrawn = 0;

/** Replies a journey spec holds open: each entry finishes one of them. */
const heldReplies = [];

/** Whether a message carries what the person of walks/robots.mjs writes, in either language. */
const says = (text, what) => Object.values(SAY).some((say) => text.includes(say[what]));

/**
 * What the shell of a journey spec's Agent runs for the conversation's newest request, and what
 * the Agent says once it has run. The home page's examples send the app's own prompts, so a
 * prompt that stops saying what an Agent needs fails the spec. `cmd` is null once the request's
 * command has run; what it printed as `reply: …` is then part of what the Agent says.
 */
function journeyTurn({ messages, system, model }) {
  const textOf = (message) =>
    typeof message.content === "string"
      ? message.content
      : (message.content ?? [])
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
  // What an Agent was taught stands in its AGENTS.md, which comes with the system prompt.
  const taught = (pattern) =>
    pattern
      .exec(textOf({ content: system ?? "" }))
      ?.slice(1)
      .find(Boolean);
  const field = (text, name) => new RegExp(`- ${name}[:：] ?\`([^\`]+)\``).exec(text)?.[1] ?? "";
  for (let at = messages.length - 1; at >= 0; at--) {
    if (messages[at].role !== "user") continue;
    const text = textOf(messages[at]);
    const shop = /https?:\/\/[\w.:]+\/practice\/shop\//.exec(text)?.[0] ?? "";
    let args = null;
    let reply = "";
    const lang = /\p{Script=Han}/u.test(text) ? "zh" : "en";
    const say = (en, zh) => (lang === "zh" ? zh : en);
    if (/monthly budget|每月预算/.test(text)) {
      args = ["update-app", lang];
      reply = say("Money Book has the monthly budget now.", "小账本加上了每月预算。");
    } else if (/Money Book|小账本/.test(text)) {
      args = ["build-app", lang];
      reply = say("Money Book is in the App Center.", "小账本已经在应用中心里了。");
    } else if (/evaluate the Test Agent on this frozen|已冻结的 Benchmark 上评估/.test(text)) {
      args = [
        "evaluate",
        ...["BENCHMARK_DIR", "model_id", "test_agent_id"].map((n) => field(text, n)),
      ];
      reply = say("The evaluation runs in the background.", "评估在后台进行。");
    } else if (/the Test Agent against its frozen|已冻结的 Benchmark 优化/.test(text)) {
      // The person's own words, the Focus, come before the workbench's part of the prompt.
      const rule = text.replace(/^\[use_skills\][^]*?\[\/use_skills\]\s*/, "").split("\n\n")[0];
      args = [
        "optimize",
        ...["BENCHMARK_DIR", "model_id", "test_agent_id"].map((n) => field(text, n)),
        rule,
      ];
      reply = say("The next version is on trial in the background.", "新版本正在后台试跑。");
    } else if (/Shop Helper|小店客服/.test(text)) {
      args = ["build-support", /\[attached file: ([^\]]+)\]/.exec(text)?.[1] ?? "", model];
      reply = say("Shop Helper is in the making, in the background.", "小店客服正在后台搭建。");
    } else if (/cable is missing|少发了一根线/.test(text)) {
      const sign = taught(/reply to a customer: (.+)\.$|结尾都署名：(.+)。$/m) ?? "";
      return { cmd: null, reply: say("The cable is on its way.", "线马上补发。") + ` ${sign}` };
    } else if (/for 20 days|20 天/.test(text)) {
      const rule = taught(/^- (.*(?:within 14 days|14 天内).*)$/m);
      const reply = rule === undefined ? say("I do not know.", "我不知道。") : say("No", "不能退");
      return { cmd: null, reply: rule === undefined ? reply : `${reply}: ${rule}` };
    } else if (says(text, "first")) {
      return { cmd: null, reply: "Hello! I am ready to draw." };
    } else if (says(text, "daily")) {
      args = ["draw"];
    } else if (says(text, "picture")) {
      // The size is in the picture's own bytes: the Agent can only name it when they reached it.
      const picture = (Array.isArray(messages[at].content) ? messages[at].content : []).find(
        (part) => part.type === "image",
      );
      const path = /\[attached image: ([^\]]+)\]/.exec(text)?.[1];
      args = ["draw", path];
      if (picture !== undefined) {
        const { width, height } = pngSize(Buffer.from(picture.source.data, "base64"));
        reply = `Your picture is ${width} by ${height}. `;
      }
    } else if (Object.values(CHORE).some((chore) => text.includes(chore(shop)))) {
      args = ["file-report", shop];
    }
    if (args === null) continue;
    const since = JSON.stringify(messages.slice(at));
    const ran = since.includes("journey-agent.mjs");
    // The printed line ends at the end of its JSON-escaped line.
    reply += /reply: ((?:[^"\\])+)/.exec(since)?.[1] ?? "";
    const script = fileURLToPath(new URL("./journey-agent.mjs", import.meta.url));
    const cmd = ["node", script, ...args].map((part) => `'${part}'`).join(" ");
    return { cmd: ran ? null : cmd, reply };
  }
  return null;
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/v1/images") {
    res.writeHead(200, { "content-type": "application/json" }).end(String(imagesDrawn));
    return;
  }
  if (req.method === "GET" && req.url === "/journey/release") {
    for (const finish of heldReplies.splice(0)) finish();
    res.writeHead(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(404).end();
    return;
  }
  if (req.url === "/release-summary") {
    const held = heldSummaries;
    heldSummaries = [];
    for (const answer of held) answer();
    res.writeHead(200).end(String(held.length));
    return;
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let json = {};
    try {
      json = JSON.parse(body);
    } catch {}
    if (req.url.startsWith("/v1/images/")) {
      const edits = req.url === "/v1/images/edits";
      if (edits !== (json.images ?? []).length > 0) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "edits take images, generations take none" } }));
        return;
      }
      imagesDrawn += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          created: 1,
          output_format: "png",
          data: [{ b64_json: (edits ? NIGHT : SUNRISE).toString("base64") }],
          usage: { input_tokens: 40, output_tokens: 200, total_tokens: 240 },
        }),
      );
      return;
    }
    const messages = json.messages || [];
    const flat = JSON.stringify(messages);
    // The title request is one out-of-band one-shot whose material is the run's own user text,
    // so it is identified by the wording of core's title Prompt (buildTitlePrompt), not by the
    // conversation content — probing for user text would let a title request read as a normal
    // turn and hand the mock's answer back as the Session's title.
    const isTitle = flat.includes("You are a title generator.");
    // After compaction the new context has only the summary left, so the message count drops
    // sharply -> reported usage drops along with it, letting compaction converge.
    const msgCount = messages.length;
    const hasToolResult = flat.includes("tool_result");
    // Child-session request: the context has only the prompt handed down by run_subagent, no parent user input.
    const isSubagentTurn = flat.includes(SUBAGENT_PROMPT) && !flat.includes("run a subagent");
    const wantsSubagent = flat.includes("run a subagent");
    // "Bad stream" test case: the first request streams half the tool_use arguments then cuts
    // the connection (no message_delta / message_stop), so MMSP fails those arguments with a
    // ToolCallArgumentParseError when the stream ends -> GenerativeModel resolves it as
    // malformed. On reconnect the engine **resends the input verbatim** — in this
    // scenario the failed attempt only has a half tool_call (never committed to the ledger), so
    // the retry request carries no [turn_retried] block and is byte-for-byte identical to the
    // first request; the mock can only tell them apart by request count (see the malformedTurns counter).
    const wantsMalformed = flat.includes("bad stream test");

    // "Auth dead" test case: KEY-BASED — requests carrying the bad key (`sk-auth-bad`,
    // the Anthropic protocol sends it as the x-api-key header) are rejected with a 401 +
    // OpenAI-compatible body code; any other key succeeds with a plain text answer. This
    // exercises the recoverable flow end to end: GenerativeModel classifies the 401 as
    // failed + code "auth" (never retried) and the composer goes dead; once the spec
    // updates the model's key via PUT /models, the very same conversation continues
    // (live unlock via credentials_updated + runtime invalidation re-reading the config).
    // Gated on !isTitle so a stray title request doesn't hit this branch.
    if (flat.includes("auth dead test") && !isTitle) {
      if (req.headers["x-api-key"] === "sk-auth-bad") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ error: { code: "invalid_api_key", message: "invalid x-api-key" } }),
        );
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      messageStart(res, msgCount);
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Auth restored; hello again." },
      ]);
      messageStop(res, "end_turn", 8);
      return;
    }

    // Background-subagent FAILURE case (background-subagent.spec): the child session's own
    // requests (its context is just the fail prompt) are rejected 401 invalid_api_key —
    // classified `auth`, which the engine never retries, so the child's run fails at once
    // and the FAILED completion report must still arrive promptly (a retryable failure
    // would climb the full ~60s reconnect ladder first — same terminal state, just slow).
    // Gated on !isTitle so the failed child's title request falls back quietly.
    if (
      flat.includes(SUBAGENT_FAIL_PROMPT) &&
      !flat.includes("background subagent fail test") &&
      !isTitle
    ) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ error: { code: "invalid_api_key", message: "mock child failure" } }),
      );
      return;
    }

    // "Quota give-up" test case: EVERY request is rejected 403 with the quota code — the
    // spec clicks the reconnect countdown's give-up button mid-wait, so the conversation
    // must never recover on its own (the abort ends it instead).
    if (flat.includes("quota giveup test") && !isTitle) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: { code: "insufficient_user_quota", message: "no active subscription" },
        }),
      );
      return;
    }

    // "Quota retry" test case: the first 5 requests of the conversation are rejected 403
    // with the provider's quota-exhaustion code (as OpenAI-compatible gateways do).
    // GenerativeModel classifies them retryable (timeout) and the engine reconnects with
    // exponential backoff (250/500/1000/2000/4000ms) — the 4s wait before retry #5 is the
    // window the spec uses to observe the live countdown and click "retry now"; the 6th
    // attempt streams a normal final answer.
    if (flat.includes("quota retry test") && !isTitle) {
      quotaTurns += 1;
      if (quotaTurns <= 5) {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "insufficient_user_quota", message: "no active subscription" },
          }),
        );
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      messageStart(res, msgCount);
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Quota recovered; the answer is 42." },
      ]);
      messageStop(res, "end_turn", 10);
      return;
    }

    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    messageStart(res, msgCount);

    if (isTitle) {
      // A subagent's title request carries **the run_subagent prompt that spawned it** and
      // nothing else (the parent's own title request never contains that prompt); respond
      // with a distinguishable title so the E2E test can tell the two titles apart.
      const forSubagent = flat.includes(SUBAGENT_PROMPT);
      block(res, 0, { type: "text", text: "" }, [
        {
          type: "text_delta",
          text: forSubagent ? "Subagent TODO summary" : "Configure Tailwind theme",
        },
      ]);
      messageStop(res, "end_turn", 8);
      return;
    }

    if (json.model === "claude-bento-first" || json.model === "claude-bento-second") {
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Served by " + json.model },
      ]);
      messageStop(res, "end_turn", 8);
      return;
    }

    const journey = journeyTurn({ messages, system: json.system, model: json.model });
    if (journey?.cmd) {
      const input = JSON.stringify({ cmd: journey.cmd, yield_time_ms: 60_000 });
      block(
        res,
        0,
        { type: "tool_use", id: "toolu_journey_" + msgCount, name: "exec_command", input: {} },
        [{ type: "input_json_delta", partial_json: input }],
      );
      messageStop(res, "tool_use", 12);
      return;
    }
    if (journey) {
      block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: journey.reply }]);
      messageStop(res, "end_turn", 8);
      return;
    }

    // Two apps at work at once (journey-many-apps.spec): the reply starts and stays open until
    // the spec asks for GET /journey/release, so "both are running" is a state, not a race.
    if (flat.includes("journey held reply")) {
      sse(res, "content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      const say = (text) =>
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text },
        });
      say("Looking into it. ");
      heldReplies.push(() => {
        say("Here is the finished answer.");
        sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
        messageStop(res, "end_turn", 12);
      });
      return;
    }

    if (flat.includes("prepare the A2UI review card")) {
      const spec = {
        type: "form",
        title: "Review request",
        fields: [
          { id: "owner", label: "Reviewer", kind: "text", required: true },
          { id: "notes", label: "Release notes", kind: "textarea" },
        ],
        submitLabel: "Use answers",
      };
      const reply = [
        "Review the changes before scheduling the release.",
        "",
        "```a2ui",
        JSON.stringify(spec),
        "```",
        "",
        "Send the review when you are ready.",
      ].join("\n");
      block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: reply }]);
      messageStop(res, "end_turn", 80);
      return;
    }

    // Find-bar fixture (find.spec): one settled reply whose body repeats a token nobody else in
    // the app writes, so the hit count is exact without depending on the app's own copy.
    if (flat.includes("find marker test")) {
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "findmarker one, findmarker two, and findmarker three.\n\n" },
        { type: "text_delta", text: "A second paragraph also says findmarker.\n" },
      ]);
      messageStop(res, "end_turn", 30);
      return;
    }

    // Files-card test case: the reply carries two backtick paths — demo.html was actually
    // written into the Workspace beforehand by the spec via files/content, while
    // missing-report.pdf doesn't exist; the card should only list the former. This branch
    // must be checked before hasToolResult (the same session's history already has a
    // first-round tool_result).
    if (flat.includes("files card test")) {
      block(res, 0, { type: "text", text: "" }, [
        {
          type: "text_delta",
          text: "Report generated: `demo.html`; the other file `missing-report.pdf` does not exist.",
        },
      ]);
      messageStop(res, "end_turn", 18);
      return;
    }

    // Files-panel rewrite test: the Agent rewrites a Workspace file while the panel has it open.
    // Keyed on the LAST message, since the history keeps every earlier request of the
    // conversation: the user's own text names the command, and its tool_result ends the turn.
    const lastMessage = JSON.stringify(messages[messages.length - 1] ?? {});
    const rewrite = /files rewrite test ([^"\\]+)/.exec(lastMessage);
    if (rewrite) {
      block(
        res,
        0,
        { type: "tool_use", id: "toolu_files_rewrite", name: "exec_command", input: {} },
        [{ type: "input_json_delta", partial_json: JSON.stringify({ cmd: rewrite[1].trim() }) }],
      );
      messageStop(res, "tool_use", 12);
      return;
    }
    if (flat.includes("files rewrite test") && lastMessage.includes("tool_result")) {
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "The file was rewritten." },
      ]);
      messageStop(res, "end_turn", 8);
      return;
    }

    if (wantsMalformed && !hasToolResult) {
      malformedTurns += 1;
      if (malformedTurns === 1) {
        sse(res, "content_block_start", {
          type: "content_block_start",
          index: 0,
          content_block: {
            type: "tool_use",
            id: "toolu_broken_1",
            name: "exec_command",
            input: {},
          },
        });
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"cmd": "ec' },
        });
        sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
        res.end(); // ends normally but is missing message_delta/message_stop -> MMSP cannot parse the half-streamed arguments
        return;
      }
      // Retry (original input resent): return a complete tool_use, then proceed normally.
      block(res, 0, { type: "tool_use", id: "toolu_retry_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd"' },
        { type: "input_json_delta", partial_json: ': "echo ok"}' },
      ]);
      messageStop(res, "tool_use", 12);
      return;
    }

    // A REPEAT delegation later in the same conversation (the task-scoped panel e2e needs a
    // second spawning Task): keyed on the LAST message only — the whole-history flags above
    // ("run a subagent" + hasToolResult) can never take this branch once a first delegation
    // sits in the history. The child flow it spawns is identical (same SUBAGENT_PROMPT). The
    // ~800ms delay keeps the e2e's two observations in order: the task boundary first CLOSES
    // the panel, and only then does this spawn auto-open it again.
    const lastFlat = JSON.stringify(messages[messages.length - 1] ?? {});
    if (lastFlat.includes("run another subagent")) {
      setTimeout(() => {
        block(
          res,
          0,
          { type: "tool_use", id: "toolu_mock_sub2", name: "run_subagent", input: {} },
          [
            { type: "input_json_delta", partial_json: '{"prompt": ' },
            { type: "input_json_delta", partial_json: `${JSON.stringify(SUBAGENT_PROMPT)}}` },
          ],
        );
        messageStop(res, "tool_use", 15);
      }, 800);
      return;
    }

    // Background-notify test case (background-notify.spec): turn 1 launches a command with
    // run_in_background (returns a process_id immediately); turn 2 closes the task while
    // the command is still running; ~2s later the command exits and the harness injects a
    // [background_task_done] user message that auto-starts a task — whose turn is keyed on
    // the LAST message (the whole-history flags can't shadow it) and acknowledges.
    const lastText = JSON.stringify(messages[messages.length - 1] ?? {});
    if (lastText.includes("background_task_done")) {
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Acknowledged: the background command finished (bg-ack)." },
      ]);
      messageStop(res, "end_turn", 9);
      return;
    }
    if (flat.includes("background subagent fail test")) {
      if (!hasToolResult) {
        block(res, 0, { type: "tool_use", id: "toolu_bgsubf_1", name: "run_subagent", input: {} }, [
          { type: "input_json_delta", partial_json: '{"prompt": ' },
          {
            type: "input_json_delta",
            partial_json: `${JSON.stringify(SUBAGENT_FAIL_PROMPT)}, "run_in_background": true}`,
          },
        ]);
        messageStop(res, "tool_use", 15);
        return;
      }
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Failing subagent dispatched in the background." },
      ]);
      messageStop(res, "end_turn", 11);
      return;
    }

    // Background-subagent test case (background-subagent.spec): the parent launches the
    // subagent with run_in_background and closes its turn; the child branch (isSubagentTurn)
    // runs its usual exec_command (sleep 1) then reports. The completion arrives as a
    // [background_task_done] user message handled by the lastText branch above.
    if (flat.includes("background subagent test")) {
      if (!hasToolResult) {
        setTimeout(() => {
          block(
            res,
            0,
            { type: "tool_use", id: "toolu_bgsub_1", name: "run_subagent", input: {} },
            [
              { type: "input_json_delta", partial_json: '{"prompt": ' },
              {
                type: "input_json_delta",
                partial_json: `${JSON.stringify(SUBAGENT_PROMPT)}, "run_in_background": true}`,
              },
            ],
          );
          messageStop(res, "tool_use", 15);
        }, 300);
        return;
      }
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Subagent dispatched in the background." },
      ]);
      messageStop(res, "end_turn", 11);
      return;
    }

    if (flat.includes("background notify test")) {
      if (!hasToolResult) {
        block(res, 0, { type: "tool_use", id: "toolu_bgn_1", name: "exec_command", input: {} }, [
          { type: "input_json_delta", partial_json: '{"cmd": "echo bg-notify; sleep 6",' },
          { type: "input_json_delta", partial_json: ' "run_in_background": true}' },
        ]);
        messageStop(res, "tool_use", 14);
        return;
      }
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Started in the background; the report will follow." },
      ]);
      messageStop(res, "end_turn", 11);
      return;
    }

    if (isSubagentTurn) {
      // Child turn 1: one tool call before reporting (see the header comment — the child needs
      // its own approval point for the nested-approval e2e). The command sleeps ~1s so the
      // whole parent Task reliably OUTLIVES the draft-flow navigation — the auto-open e2e
      // needs the client to attach while the spawn is still live (a real model is far slower;
      // without the sleep the mock finishes the entire tree before the page even connects).
      // Turn 2: the report text, the exact string the title branch keys on.
      if (!hasToolResult) {
        block(res, 0, { type: "tool_use", id: "toolu_sub_exec", name: "exec_command", input: {} }, [
          { type: "input_json_delta", partial_json: '{"cmd"' },
          { type: "input_json_delta", partial_json: ': "sleep 1; echo counting"}' },
        ]);
        messageStop(res, "tool_use", 10);
        return;
      }
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Subagent report: 3 TODOs" },
      ]);
      messageStop(res, "end_turn", 12);
      return;
    }

    // Background-process test case (processes.spec): an exec_command that outlives its
    // yield window — the engine promotes it to a background process with a process_id,
    // which the session's process list (details popover) must surface and be able to stop.
    // The tiny yield keeps the turn snappy; `sleep 600` stands in for a dev server.
    if (flat.includes("background server test") && !hasToolResult) {
      block(res, 0, { type: "tool_use", id: "toolu_bg_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd": "sleep 600",' },
        { type: "input_json_delta", partial_json: ' "yield_time_ms": 300}' },
      ]);
      messageStop(res, "tool_use", 14);
      return;
    }

    // Background process that EXITS on its own (processes.spec: the exited row keeps its
    // "已退出" label and gains a remove button that deletes the entry from the list). The
    // command outlives the 300ms yield window — so it is promoted to background — and
    // exits ~200ms later, leaving an exited entry behind.
    if (flat.includes("background exit test") && !hasToolResult) {
      block(res, 0, { type: "tool_use", id: "toolu_bgexit_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd": "sleep 0.5",' },
        { type: "input_json_delta", partial_json: ' "yield_time_ms": 300}' },
      ]);
      messageStop(res, "tool_use", 14);
      return;
    }

    // A running and an exited background process side by side (processes.spec: the list's
    // "clear exited" action removes the exited row and leaves the running one). Two calls in
    // one turn, both past their 300ms yield window: a long sleep that stays up, and a short
    // one that exits ~200ms later — with a command line too long for its row, so the same
    // spec can hover it and read the whole command in the tooltip.
    if (flat.includes("background pair test") && !hasToolResult) {
      block(res, 0, { type: "tool_use", id: "toolu_bgpair_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd": "sleep 600",' },
        { type: "input_json_delta", partial_json: ' "yield_time_ms": 300}' },
      ]);
      block(res, 1, { type: "tool_use", id: "toolu_bgpair_2", name: "exec_command", input: {} }, [
        {
          type: "input_json_delta",
          partial_json: `{"cmd": "sleep 0.5 && echo ${PAIR_LONG_ECHO}",`,
        },
        { type: "input_json_delta", partial_json: ' "yield_time_ms": 300}' },
      ]);
      messageStop(res, "tool_use", 28);
      return;
    }

    // Slow tool-output test case (reload-midstream.spec): a real exec_command whose output
    // streams one line every 200ms for ~8s — long enough to reload the page mid-stream and
    // watch the output keep growing afterwards.
    if (flat.includes("slow stream test") && !hasToolResult) {
      block(res, 0, { type: "tool_use", id: "toolu_slow_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd": "for i in $(seq 1 40); do' },
        { type: "input_json_delta", partial_json: ' echo line $i; sleep 0.2; done"}' },
      ]);
      messageStop(res, "tool_use", 14);
      return;
    }

    if (flat.includes("activity clock fixture") && !isTitle) {
      const scenario = flat.includes("activity clock fixture tool")
        ? "tool"
        : flat.includes("activity clock fixture thinking")
          ? "thinking"
          : "text";
      const answer = (index) => {
        const chunk = (text) =>
          sse(res, "content_block_delta", {
            type: "content_block_delta",
            index,
            delta: { type: "text_delta", text },
          });
        sse(res, "content_block_start", {
          type: "content_block_start",
          index,
          content_block: { type: "text", text: "" },
        });
        let n = 0;
        const next = () => {
          chunk(`answer-part-${++n} `);
          if (n < 16) setTimeout(next, 180);
          else {
            sse(res, "content_block_stop", { type: "content_block_stop", index });
            messageStop(res, "end_turn", 24);
          }
        };
        next();
      };
      if (scenario === "text" || hasToolResult) {
        answer(0);
      } else {
        sse(res, "content_block_start", {
          type: "content_block_start",
          index: 0,
          content_block: { type: "thinking", thinking: "" },
        });
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: "Reviewing the notes." },
        });
        const thinkingMs = flat.includes("thinking reload") ? 4500 : 700;
        setTimeout(() => {
          sse(res, "content_block_delta", {
            type: "content_block_delta",
            index: 0,
            delta: { type: "signature_delta", signature: "sig_activity_clock" },
          });
          sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
          if (scenario === "thinking") answer(1);
          else {
            block(res, 1, { type: "tool_use", id: "clock_tool", name: "exec_command", input: {} }, [
              { type: "input_json_delta", partial_json: '{"cmd":"pwd"}' },
            ]);
            messageStop(res, "tool_use", 12);
          }
        }, thinkingMs);
      }
      return;
    }

    // Ten tool calls interleaved with thinking exercise a saved two-digit tool count.
    if (flat.includes("ten-step work history") && !isTitle) {
      const path = "资料/每周 总结/评审 记录.md";
      const calls = [
        ["write_file", { file_path: path, content: "Draft", description: "起草评审记录" }],
        ["read_file", { file_path: path, description: "阅读初稿" }],
        [
          "edit_file",
          {
            file_path: path,
            old_string: "Draft",
            new_string: "Reviewed",
            description: "修订评审记录",
          },
        ],
        ["exec_command", { cmd: "pwd", description: "确认工作目录" }],
        ...Array.from({ length: 6 }, () => [
          "read_file",
          { file_path: path, description: "核对本周评审记录" },
        ]),
      ];
      const completed = [...flat.matchAll(/toolu_work_history_(\d+)/g)].reduce(
        (n, match) => Math.max(n, Number(match[1])),
        0,
      );
      const call = calls[completed];
      if (!call) {
        block(res, 0, { type: "text", text: "" }, [
          { type: "text_delta", text: "The review notes are ready." },
        ]);
        messageStop(res, "end_turn", 12);
      } else {
        block(
          res,
          0,
          { type: "thinking", thinking: "" },
          [{ type: "thinking_delta", thinking: `Reviewing item ${completed + 1}.` }],
          { type: "signature_delta", signature: "sig_mock_review" },
        );
        block(
          res,
          1,
          { type: "tool_use", id: `toolu_work_history_${completed + 1}`, name: call[0], input: {} },
          [{ type: "input_json_delta", partial_json: JSON.stringify(call[1]) }],
        );
        messageStop(res, "tool_use", 24);
      }
      return;
    }

    // Two approval gates let the real Session stay on each page until the browser advances it.
    if (flat.includes("activity pages test") && !isTitle) {
      if (flat.includes("toolu_activity_2")) {
        block(res, 0, { type: "text", text: "" }, [
          { type: "text_delta", text: "Both tools finished." },
        ]);
        messageStop(res, "end_turn", 12);
      } else {
        const step = hasToolResult ? 2 : 1;
        const thinking =
          step === 1 ? "I will check the first entry." : "I will compare the second entry.";
        block(res, 0, { type: "thinking", thinking: "" }, [{ type: "thinking_delta", thinking }], {
          type: "signature_delta",
          signature: "sig_mock_activity",
        });
        block(
          res,
          1,
          { type: "tool_use", id: `toolu_activity_${step}`, name: "exec_command", input: {} },
          [
            {
              type: "input_json_delta",
              partial_json: JSON.stringify({ cmd: `printf 'entry ${step}'` }),
            },
          ],
        );
        messageStop(res, "tool_use", 24);
      }
      return;
    }

    // Sticky-rows test case (sticky-rows.spec): one work group of a thinking step and three
    // exec_command calls whose output is one long run of numbers, so every line of an open
    // output block is full of text, edge to edge, while it scrolls under the pinned rows.
    if (flat.includes("sticky rows test") && !hasToolResult) {
      block(
        res,
        0,
        { type: "thinking", thinking: "" },
        [{ type: "thinking_delta", thinking: "Three commands will print the numbers." }],
        { type: "signature_delta", signature: "sig_mock_sticky" },
      );
      for (let i = 1; i <= 3; i++) {
        block(
          res,
          i,
          { type: "tool_use", id: `toolu_sticky_${i}`, name: "exec_command", input: {} },
          [{ type: "input_json_delta", partial_json: `{"cmd": "seq -s ' ' ${i} 4000"}` }],
        );
      }
      messageStop(res, "tool_use", 40);
      return;
    }

    // Held-summary test case (queue-while-compacting.spec): the wording of core's compaction
    // Prompt in the last message tells a request for a summary from a message to answer.
    if (flat.includes("held summary test") && !isTitle) {
      const content = messages.at(-1)?.content;
      const said =
        typeof content === "string"
          ? content
          : (content ?? []).filter((part) => part.type === "text").at(-1)?.text;
      const reply = (text) => {
        block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text }]);
        messageStop(res, "end_turn", 20);
      };
      if (said?.includes("[/summary]")) {
        heldSummaries.push(() => reply("[summary]\nThis is the held summary test.\n[/summary]"));
      } else {
        reply(`Answer to: ${said}`);
      }
      return;
    }

    // Slow TEXT test case (reload-midstream.spec): a single text block streamed one delta
    // every 200ms (~8s total) so the page can be reloaded while the assistant text is
    // still streaming. Single turn: ends with end_turn, no tool call.
    if (flat.includes("slow text test")) {
      sse(res, "content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      let n = 0;
      const tick = () => {
        n += 1;
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: `chunk-${n} ` },
        });
        if (n < 40) {
          setTimeout(tick, 200);
        } else {
          sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
          messageStop(res, "end_turn", 80);
        }
      };
      tick();
      return;
    }

    // Scroll-bounce test case (scroll-follow-bounce.spec): a reply that grows by a visible step
    // on every commit — one three-line paragraph every 50ms for ~4s — so the reader can wheel up
    // from the bottom while the transcript is still following new text. Every request of that
    // conversation answers this way, so the spec can stream one reply per gesture.
    if (flat.includes("scroll bounce test")) {
      sse(res, "content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      const filler =
        "The transcript keeps following this reply while it grows, and a reader who scrolls " +
        "up from the bottom must stay exactly where the gesture left them, however much text " +
        "arrives below, until they scroll back down or press the button that returns them.";
      let n = 0;
      const tick = () => {
        n += 1;
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: `Paragraph ${n}. ${filler}\n\n` },
        });
        if (n < 80) {
          setTimeout(tick, 50);
        } else {
          sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
          messageStop(res, "end_turn", 4000);
        }
      };
      tick();
      return;
    }

    if (wantsSubagent && !hasToolResult) {
      block(res, 0, { type: "tool_use", id: "toolu_mock_sub", name: "run_subagent", input: {} }, [
        { type: "input_json_delta", partial_json: '{"prompt": ' },
        { type: "input_json_delta", partial_json: `${JSON.stringify(SUBAGENT_PROMPT)}}` },
      ]);
      messageStop(res, "tool_use", 15);
      return;
    }

    if (hasToolResult) {
      // Turn 2: final answer text. The first sentence is asserted verbatim across several specs —
      // keep it byte-identical and in its own paragraph. The rest is a rendering fixture for
      // chat.spec: a ~170-char bare URL inside a CJK sentence (must autolink, open in a new tab,
      // and wrap instead of widening the page) plus a Markdown table with an unbreakable
      // 118-char plain token (must scroll inside the message body, not push the page wide).
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Command finished; " },
        { type: "text_delta", text: "the result looks as expected.\n\n" },
        { type: "text_delta", text: "长链接折行验证：完整报告地址是 " },
        {
          type: "text_delta",
          text: "https://example.com/penguin-harness/reports/2026-07/agent-session-0123456789abcdef0123456789abcdef/artifacts/deep-verification-run-with-a-very-long-descriptive-file-name-v3.html",
        },
        { type: "text_delta", text: " ，请在浏览器中打开查看。\n\n" },
        { type: "text_delta", text: "| 指标 | 标识 | 说明 |\n| --- | --- | --- |\n" },
        {
          type: "text_delta",
          text: "| 会话 | agent-session-0123456789abcdef0123456789abcdef-0123456789abcdef0123456789abcdef-final | 长标识验证表格横向滚动 |\n",
        },
        { type: "text_delta", text: "| 结果 | completed | 全部通过 |\n" },
      ]);
      messageStop(res, "end_turn", 20);
      return;
    }

    // Turn 1: thinking + text + tool_use, streamed with small delays.
    const steps = [];
    steps.push(() =>
      block(
        res,
        0,
        { type: "thinking", thinking: "" },
        [
          { type: "thinking_delta", thinking: "Let me look at " },
          { type: "thinking_delta", thinking: "the directory structure" },
        ],
        { type: "signature_delta", signature: "sig_mock_abc" },
      ),
    );
    steps.push(() =>
      block(res, 1, { type: "text", text: "" }, [
        { type: "text_delta", text: "I'll run a command to check." },
      ]),
    );
    steps.push(() =>
      block(res, 2, { type: "tool_use", id: "toolu_mock_1", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd"' },
        { type: "input_json_delta", partial_json: ': "ls -la"}' },
      ]),
    );
    let i = 0;
    const run = () => {
      if (i < steps.length) {
        steps[i]();
        i += 1;
        setTimeout(run, 120);
      } else {
        messageStop(res, "tool_use", 30);
      }
    };
    run();
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock-llm on http://127.0.0.1:${PORT}`);
});

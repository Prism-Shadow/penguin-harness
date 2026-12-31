/**
 * Mock Anthropic Messages API (streaming SSE) for E2E.
 * Branches on request body:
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
 *  - "long reply test" -> a reply of 300 parts at once (headings, prose, lists, code), then one more
 *    part each 200ms for ~2min (reply-parts.spec leaves it and comes back)
 *  - "scroll bounce test" -> a three-line paragraph every 50ms for ~4s, for every request of
 *    that conversation; with "without an end" until it is stopped (scroll-follow-bounce.spec
 *    wheels up while each reply streams)
 *  - "still at rest test <n>" -> a finished reply whose kind goes round with <n>: prose, a table, a
 *    code block, a file the card under it lists, a picture without a size, a diagram
 *    (still-at-rest.spec parks a reader in a long conversation of them, diagram-rest.spec asks for
 *    the diagram)
 *  - "heavy turn test" -> 70 KB of text and a tool_use, then 40 paragraphs: the first read of that
 *    conversation begins in the middle of the turn (history-prepend-anchor.spec)
 *  - "sticky rows test" -> thinking + three tool_use(exec_command) printing long runs of numbers
 *    (sticky-rows.spec scrolls an open output under the pinned group head and tool row)
 *  - last message has tool_result -> final text (turn 2)
 *  - otherwise (first user turn) -> thinking + text + tool_use(exec_command)
 */
import http from "node:http";

/** The run_subagent prompt; also the marker the mock uses to detect "this is the child session's own request". */
const SUBAGENT_PROMPT = "Count the TODO items in the repository";
/** The long tail of the "background pair test" exited command (processes.spec hovers the row and expects this whole line in the tooltip). */
const PAIR_LONG_ECHO =
  "the-exited-process-whose-command-line-runs-far-past-the-width-of-its-row-in-the-details-card";
/** Background-subagent FAILURE prompt: the child session's every request is rejected 400, so its run fails after the retry ladder. */
const SUBAGENT_FAIL_PROMPT = "Fail the TODO count on purpose";

/** A child that asks for nothing and writes more than a screen (subagent-waits.spec reads it while its sibling asks). */
const SUBAGENT_READER_PROMPT = "Read the release notes aloud";

const PORT = Number(process.env.MOCK_PORT || 8931);

/** Count of non-replay requests seen in the "bad stream" conversation: the 1st is cut off (malformed), later ones are retries that get a full tool call. */
let malformedTurns = 0;

/** Count of requests seen in the "overload retry" conversation: the first 2 are answered 503, the 3rd streams normally. */
let overloadTurns = 0;

/** A provider with too much to do: every request is worth sending again. */
function overloaded(res) {
  res.writeHead(503, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { type: "overloaded_error", message: "too busy right now" } }));
}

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

const server = http.createServer((req, res) => {
  if (req.method !== "POST") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let json = {};
    try {
      json = JSON.parse(body);
    } catch {}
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

    // "Overload give-up" test case: EVERY request is answered 503, so the conversation never
    // recovers on its own: the spec gives up during a wait.
    if (flat.includes("overload giveup test") && !isTitle) return overloaded(res);

    // "Overload retry" test case: the first 2 requests of the conversation are answered 503. The
    // wait before the 3rd is the ladder's 4 s, the window in which the spec sees the countdown and
    // clicks "retry now"; the 3rd attempt streams a normal final answer.
    if (flat.includes("overload retry test") && !isTitle) {
      overloadTurns += 1;
      if (overloadTurns <= 2) return overloaded(res);
      overloadTurns = 0;
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      messageStart(res, msgCount);
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Service is back; the answer is 42." },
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

    // Formula fixture (formula-fits.spec): formulas in running text that fit, one that is wider than a
    // phone, and the same one on a line of its own.
    if (flat.includes("formula test") && !isTitle) {
      const long = Array.from({ length: 24 }, (_, i) => `a_{${i}}`).join("+");
      const reply = [
        "The tide $f(x)$ rises at noon.",
        "The buoy $a_n$ is lit, then $x_i^2$, $\\sqrt{x_j}$, $\\hat{y}_j$ and $\\frac{a_n}{b_g}$.",
        `The harbour $\\left(${long}\\right)$ is long.`,
        `$$\n${long}\n$$`,
      ].join("\n\n");
      block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: reply }]);
      messageStop(res, "end_turn", 40);
      return;
    }

    // Message-menu test case (context-menus.spec): one reply with everything a right-click tells
    // apart: words, a web link, a file of the Workspace the spec wrote there, and a code block.
    if (flat.includes("message menu test")) {
      const reply = [
        "The tables are in order.",
        "They come from [the harbour office](https://example.com/tides), and [the plan](plan.md) follows them.",
        "```sh\npnpm run harbour\n```",
        "Written to `plan.md`.",
      ].join("\n\n");
      block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: reply }]);
      messageStop(res, "end_turn", 40);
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

    // Tool-picture test: the Agent reads the picture the spec put into the Workspace, so the
    // call's result is an image.
    if (flat.includes("tool picture test") && !hasToolResult && !isTitle) {
      block(res, 0, { type: "tool_use", id: "toolu_picture", name: "read_file", input: {} }, [
        { type: "input_json_delta", partial_json: JSON.stringify({ file_path: "photo.png" }) },
      ]);
      messageStop(res, "tool_use", 12);
      return;
    }

    // Picture test case: the reply shows a picture, whose name says how soon the spec serves it, and
    // a diagram between two lines of text.
    const pictured = /(soon|late) picture test/.exec(flat);
    if (pictured) {
      block(res, 0, { type: "text", text: "" }, [
        {
          type: "text_delta",
          text: [
            "Here is the sketch.",
            `![A sketch](/sketches/${pictured[1]}.svg)`,
            "And how it works:",
            `\`\`\`mermaid\nflowchart TD\n  A[Read ${pictured[1]}] --> B[Think] --> C[Write]\n\`\`\``,
            "That is all of it.",
          ].join("\n\n"),
        },
      ]);
      messageStop(res, "end_turn", 30);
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

    // A command in a later Task of the same conversation (sent-while-unread.spec), by the last
    // message as above: under always-ask it waits for an answer of its own.
    if (lastFlat.includes("run it once more")) {
      block(res, 0, { type: "tool_use", id: "toolu_mock_2", name: "exec_command", input: {} }, [
        { type: "input_json_delta", partial_json: '{"cmd": "ls -la"}' },
      ]);
      messageStop(res, "tool_use", 15);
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

    // One of two subagents asks (subagent-waits.spec): the parent launches both in the background and
    // ends its turn. The reader writes more than a screen and calls no tool; its sibling is the
    // usual child, whose command asks under always-ask.
    if (flat.includes("two subagents test")) {
      if (!hasToolResult) {
        [SUBAGENT_READER_PROMPT, SUBAGENT_PROMPT].forEach((prompt, i) =>
          block(
            res,
            i,
            { type: "tool_use", id: `toolu_two_${i}`, name: "run_subagent", input: {} },
            [
              {
                type: "input_json_delta",
                partial_json: JSON.stringify({
                  prompt,
                  description: prompt,
                  run_in_background: true,
                }),
              },
            ],
          ),
        );
        messageStop(res, "tool_use", 25);
        return;
      }
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: "Both subagents are on their way." },
      ]);
      messageStop(res, "end_turn", 11);
      return;
    }
    if (flat.includes(SUBAGENT_READER_PROMPT)) {
      const sentence = "What changed, and what a person sees of it. ".repeat(6);
      block(
        res,
        0,
        { type: "text", text: "" },
        Array.from({ length: 24 }, (_, n) => ({
          type: "text_delta",
          text: `Note ${n + 1}. ${sentence}\n\n`,
        })),
      );
      messageStop(res, "end_turn", 900);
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

    // The approval card's cases (approval-card.spec): an edit of forty lines with a character nobody
    // sees far below the fold, then two commands at once whose cards are the same size.
    if (flat.includes("approval card test") && !isTitle) {
      const lines = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
      const calls = !flat.includes("toolu_card_edit")
        ? [
            [
              "edit",
              "edit_file",
              {
                file_path: "docs/plan.md",
                old_string: lines.join("\n"),
                new_string: lines.join("\n").replace("line 38", "li\u200bne 38"),
              },
            ],
          ]
        : !flat.includes("toolu_card_one")
          ? [
              ["one", "exec_command", { cmd: "printf card-1" }],
              ["two", "exec_command", { cmd: "printf card-2" }],
            ]
          : [];
      if (calls.length === 0) {
        block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: "Cards done." }]);
        messageStop(res, "end_turn", 12);
        return;
      }
      calls.forEach(([id, name, args], i) =>
        block(res, i, { type: "tool_use", id: `toolu_card_${id}`, name, input: {} }, [
          { type: "input_json_delta", partial_json: JSON.stringify(args) },
        ]),
      );
      messageStop(res, "tool_use", 24);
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

    // A long reply, most of it there at once, that goes on being written (reply-parts.spec).
    if (flat.includes("long reply test")) {
      const kinds = [
        (i) => `## Part ${i}`,
        (i) =>
          `Words of part ${i}, long enough to go on in a second line of the column they are in, whatever its width may be at the time.`,
        (i) => `- one of part ${i}\n- two of part ${i}`,
        (i) => `\`\`\`ts\nconst part${i} = ${i};\n\`\`\``,
      ];
      const part = (i) => `${kinds[i % kinds.length](i)}\n\n`;
      const say = (text) =>
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text },
        });
      sse(res, "content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      let n = 300;
      say(Array.from({ length: n }, (_, i) => part(i + 1)).join(""));
      const tick = () => {
        if (res.destroyed) return;
        n += 1;
        say(part(n));
        if (n < 900) return void setTimeout(tick, 200);
        sse(res, "content_block_stop", { type: "content_block_stop", index: 0 });
        messageStop(res, "end_turn", 80);
      };
      setTimeout(tick, 200);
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

    // Still-at-rest test case (still-at-rest.spec, diagram-rest.spec): replies of many heights, and
    // in them what gets its height late: a table, a code block coloured after it is drawn, a card of
    // files the server is asked about, a picture that says no size, a diagram.
    const rest = isTitle ? null : /still at rest test (\d+)/.exec(lastFlat);
    if (rest) {
      const n = Number(rest[1]);
      const prose = (lines) =>
        `Reply ${n}. ${"Some words to read in this reply. ".repeat(3 * lines)}`;
      const parts = [
        prose(2 + (n % 5)),
        [
          prose(1 + (n % 3)),
          "| Package | Role | Lines |\n| --- | --- | ---: |\n" +
            Array.from(
              { length: 3 + (n % 4) },
              (_, i) => `| \`part-${i}\` | row ${i} of table ${n} | ${(i + n) * 137} |`,
            ).join("\n"),
          "- first point\n- second point\n- third point",
          `\`\`\`js\n${`const step${n} = await measure("a long conversation", ${n});\n`.repeat(3 + (n % 7))}\`\`\``,
          `The notes are in \`notes.md\`; \`missing-${n}.md\` is not there yet.`,
          `![A picture](/penguin-logo.svg?${n})`,
          `\`\`\`mermaid\nflowchart LR\n  A[Ask ${n}] --> B[Read] --> C[Answer]\n\`\`\``,
        ][n % 7],
        prose(1 + (n % 2)),
      ];
      block(res, 0, { type: "text", text: "" }, [{ type: "text_delta", text: parts.join("\n\n") }]);
      messageStop(res, "end_turn", 200);
      return;
    }

    if (flat.includes("heavy turn test") && !isTitle) {
      const words = (n) => `Part ${n}. ${"Some words to read in this turn. ".repeat(12)}`;
      const paragraphs = Array.from({ length: hasToolResult ? 40 : 170 }, (_, i) => words(i + 1));
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: paragraphs.join("\n\n") },
      ]);
      if (!hasToolResult)
        block(res, 1, { type: "tool_use", id: "toolu_heavy", name: "exec_command", input: {} }, [
          { type: "input_json_delta", partial_json: '{"cmd": "true"}' },
        ]);
      messageStop(res, hasToolResult ? "end_turn" : "tool_use", 200);
      return;
    }

    // Follow-resize test case (follow-resize.spec): prose between code blocks of many heights. A
    // code block off screen is not laid out and stands at the height it last had, so a change of
    // the transcript's width gives the blocks near its edge another height a step later.
    if (lastFlat.includes("follow resize test") && !isTitle) {
      const text = Array.from({ length: 12 }, (_, i) => {
        const line = `const step${i} = await measure("the transcript follows its end", ${i});`;
        return (
          `Step ${i + 1}. ${"The text above and below a block of code wraps at the reply's width. ".repeat(4)}\n\n` +
          `\`\`\`js\n${Array.from({ length: 3 + ((i * 7) % 17) }, () => line).join("\n")}\n\`\`\``
        );
      }).join("\n\n");
      block(res, 0, { type: "text", text: "" }, [
        { type: "text_delta", text: `${text}\n\nEnd of the steps.` },
      ]);
      messageStop(res, "end_turn", 4000);
      return;
    }

    // Scroll-bounce test case (scroll-follow-bounce.spec): a reply that grows by a visible step
    // on every commit — one three-line paragraph every 50ms for ~4s — so the reader can wheel up
    // from the bottom while the transcript is still following new text. Every request of that
    // conversation answers this way, so the spec can stream one reply per gesture. "Without an end"
    // it goes on until it is stopped, for two minutes at most: on a slow machine a gesture takes
    // longer than any fixed reply.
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
      const last = flat.includes("without an end") ? 2400 : 80;
      let n = 0;
      const tick = () => {
        n += 1;
        sse(res, "content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: `Paragraph ${n}. ${filler}\n\n` },
        });
        if (res.destroyed) return;
        if (n < last) {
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

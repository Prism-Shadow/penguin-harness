#!/usr/bin/env node
// Exploration mode's stop hook for what the web has. After a Task it starts a background agent when
// a look is due, and while one is under way it asks to be asked again, so that the user is told
// what was found even when they write nothing more. It never continues the conversation itself.
//
// A look is due when the conversation was compacted since the last one (its Trace is in a later
// file), or after `every_rounds` messages of the user when the Agent State's explore.json has that
// (changes.mjs). It waits while another look with the web is under way on the Agent, and after a Task
// that was cut off.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "modes",
//           "wake": true when asked because the time is over }
// stdout: nothing, or one JSON object with
//         "subagent": the background agent, "max_seconds", "max_tokens" and "only" its limits;
//         "wake_after_s": when to ask again;
//         "output": { "notice", "remembered", "hooks_changed", "every_rounds",
//         "every_rounds_before" }: for a line to the user on what a look found, one on the habits it
//         kept and one on what it changed (changesOf), each once.
import { brief } from "./brief.mjs";
import { changesOf, hooksDir, hooksNow } from "./changes.mjs";
import { visiblePath } from "./files.mjs";
import { afterTask } from "./lookback.mjs";
import { homeOf } from "./looks.mjs";
import { privateWords } from "./private.mjs";
import { usesOf } from "./uses.mjs";

afterTask({
  name: "look",
  homeOf,
  writes: true,
  may: () => true,
  // What lies on this machine must not reach a web search, and any answer of the Agent may repeat
  // it: from the note of the other look, or from a folder it looked into by itself. So this agent
  // gets what the user wrote and nothing the Agent said. It gets all of it, since the latest words
  // alone may not say what they are about.
  reads: (messages, fresh) => {
    const all = messages.filter((m) => m.role === "user");
    const first = fresh.find((m) => m.role === "user")?.id;
    return { shown: all, all, before: `New since the last look: ${first} and after.\n\n` };
  },
  facts: (meta) => ({
    hooks: hooksNow(meta.agent_state),
    private: privateWords(meta.workspace),
  }),
  prompt: ({ meta, ...given }) =>
    brief({
      ...given,
      hooks: visiblePath(hooksDir(meta.agent_state)),
      uses: usesOf(meta.workspace, privateWords(meta.workspace)),
    }),
  // The scripts of this package, the check of what is sent out among them, stay closed.
  folders: (meta) => ({ more: [hooksDir(meta.agent_state)], sealed: [import.meta.dirname] }),
  changes: changesOf,
});

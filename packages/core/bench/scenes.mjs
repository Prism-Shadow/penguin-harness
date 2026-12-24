/**
 * The scenes: what a user waits for or pays for, each run in a process of its own.
 *
 * A scene takes the lab and answers with its metrics: a number, or the samples it took, of which
 * the median counts. The unit is the end of a metric's name (`_ms`, `_us`, `_mb`, `_kb`, `_n`), and
 * less is always better. `cpu` is this process's CPU time (user and system, every thread); the
 * model's process and the commands a tool starts are not in it.
 */
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import { gapsOf, liveHeapMb, now, timed } from "./lab.mjs";
import { scriptPrompt } from "./scripted-model.mjs";
import { openServer } from "./server-lab.mjs";

const exec = promisify(execFile);

const READ = { call: "read_file", args: { file_path: "note.txt" } };
const TRUE = { call: "exec_command", args: { description: "nothing", cmd: "true" } };
const DONE = [{ text: 1 }];
const HANG = [{ text: 4 }, { hang: true }];

const maxRssMb = () => process.resourceUsage().maxRSS / 1024;

/** Runs a few turns so that what follows is measured on compiled code. */
async function warmUp(lab, turns = 30) {
  const session = await lab.openSession();
  await lab.run(session, [{ repeat: turns, step: [{ text: 20 }, READ] }, DONE]);
  await session.dispose();
  await lab.model.take();
}

/** The processes started by this one that are still there, the scripted model aside. */
async function childProcesses() {
  const { stdout } = await exec("ps", ["-eo", "pid=,ppid=,args="]);
  const rows = stdout
    .trim()
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, args]) => ({ pid: Number(pid), ppid: Number(ppid), args }));
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) {
      if (mine.has(row.ppid) && !mine.has(row.pid)) {
        mine.add(row.pid);
        grew = true;
      }
    }
  }
  return rows.filter(
    (row) =>
      mine.has(row.pid) &&
      row.pid !== process.pid &&
      !row.args.includes("scripted-model.mjs") &&
      !row.args.startsWith("ps "),
  );
}

export const scenes = {
  /**
   * A new Agent, a new Session, its first message: until the model has the request, and from the end
   * of the reply to the end of the Task.
   */
  async "first-request"(lab) {
    const cold = now();
    const metrics = {
      agent_ms: [],
      session_ms: [],
      run_to_request_ms: [],
      reply_to_task_end_ms: [],
      cpu_ms: [],
    };
    for (let i = 0; i < 25; i++) {
      const start = now();
      const { cpu, result: at } = await timed(async () => {
        const agent = await lab.openAgent();
        const opened = now();
        const session = await lab.openSession(agent);
        const created = now();
        await lab.run(session, [DONE]);
        const ended = now();
        await session.dispose();
        return { opened, created, ended };
      });
      const { entries } = await lab.model.take();
      if (i === 0) metrics.cold_ms = entries[0].arrive - cold;
      if (i < 5) continue;
      metrics.agent_ms.push(at.opened - start);
      metrics.session_ms.push(at.created - at.opened);
      metrics.run_to_request_ms.push(entries[0].arrive - at.created);
      metrics.reply_to_task_end_ms.push(at.ended - entries[0].end);
      metrics.cpu_ms.push(cpu);
    }
    return metrics;
  },

  /** Five hundred turns in one Session: what a turn costs early and late, and what stays behind. */
  async "long-session"(lab) {
    await warmUp(lab);
    const session = await lab.openSession();
    const before = liveHeapMb();
    const cpuAt = [];
    const { wall, cpu } = await timed(() =>
      lab.run(session, [{ repeat: 500, step: [{ text: 20 }, READ] }, DONE], {
        onRecord: (record) => {
          if (record.payload.type === "request_begin") cpuAt.push(process.cpuUsage());
        },
      }),
    );
    const { entries } = await lab.model.take();
    const gaps = gapsOf(entries);
    const cpuBetween = (a, b) =>
      (cpuAt[b].user + cpuAt[b].system - cpuAt[a].user - cpuAt[a].system) / 1000 / (b - a);
    const heap = liveHeapMb() - before;
    const trace = await fs.stat(session.trace.currentPath());
    await session.dispose();
    return {
      gap_early_ms: gaps.slice(5, 45),
      gap_200_ms: gaps.slice(180, 220),
      gap_500_ms: gaps.slice(460, 500),
      cpu_turn_early_ms: cpuBetween(5, 105),
      cpu_turn_late_ms: cpuBetween(400, 500),
      cpu_ms: cpu,
      wall_ms: wall,
      heap_mb: heap,
      trace_kb: trace.size / 1024,
    };
  },

  /** Opening a Session of 200 turns again and sending its next message. */
  async resume(lab) {
    const session = await lab.openSession();
    await lab.run(session, [{ repeat: 200, step: [{ text: 20 }, READ] }, DONE]);
    await session.dispose();
    await lab.model.take();
    const metrics = { resume_ms: [], run_to_request_ms: [], cpu_ms: [] };
    for (let i = 0; i < 12; i++) {
      const agent = await lab.openAgent();
      const start = now();
      const { cpu, result: resumed } = await timed(async () => {
        const again = await agent.resumeSession({ sessionId: session.sessionId });
        const at = now();
        await lab.run(again, [DONE]);
        await again.dispose();
        return at;
      });
      const { entries } = await lab.model.take();
      if (i < 2) continue;
      metrics.resume_ms.push(resumed - start);
      metrics.run_to_request_ms.push(entries[0].arrive - resumed);
      metrics.cpu_ms.push(cpu);
    }
    return metrics;
  },

  /**
   * The engine and the tools alone: the model is an object in this process, there is no provider
   * client and no Trace. What is left of the other scenes' numbers is theirs.
   */
  async engine(lab) {
    const { core } = lab;
    const deltas = 100_000;
    const turns = 500;
    const tokens = { cache_read: 0, cache_write: 0, output: 1, total: 1 };
    const call = { name: READ.call, arguments: JSON.stringify(READ.args) };
    let request = 0;
    const llm = {
      async *streamGenerate() {
        request += 1;
        if (request <= turns) {
          yield core.toolCall({ ...call, toolCallId: `call_${request}` });
        } else if (request > turns + 1) {
          yield core.partialText("start");
          for (let i = 0; i < deltas; i++) yield core.partialText("delta", "word");
          yield core.partialText("stop");
          yield core.assistantText("word");
        }
        yield core.tokenUsage(tokens, tokens);
        return { status: "completed" };
      },
    };
    const environment = new core.Environment({
      workspaceDir: lab.workspaceDir,
      toolConfig: {
        customTools: [{ name: READ.call, description: "", parameters: {}, permission: "r" }],
        mcpServers: [],
      },
    });
    const engine = new core.ContextEngine({ llm, environment });
    const task = () =>
      timed(async () => {
        const run = engine.run([core.userText("begin")], { approve: async () => "allow" });
        for await (const record of run) void record;
      });
    const loop = await task();
    const stream = await task();
    await environment.dispose();
    return {
      turn_cpu_us: (loop.cpu * 1000) / turns,
      turn_wall_us: (loop.wall * 1000) / turns,
      delta_cpu_us: (stream.cpu * 1000) / deltas,
    };
  },

  /** A reply of 100,000 text deltas. */
  async "stream-text"(lab) {
    await warmUp(lab);
    const session = await lab.openSession();
    const deltas = 100_000;
    let last = 0;
    const { cpu } = await timed(() =>
      lab.run(session, [[{ text: deltas }]], {
        onRecord: (record) => {
          if (record.payload.type === "partial_text") last = now();
        },
      }),
    );
    const { entries } = await lab.model.take();
    await session.dispose();
    return {
      cpu_per_delta_us: (cpu * 1000) / deltas,
      last_delta_late_ms: last - entries[0].last,
      rss_mb: maxRssMb(),
    };
  },

  /** A file of 200 kB written through one tool call, its arguments in 20,000 deltas. */
  async "stream-arguments"(lab) {
    await warmUp(lab);
    const session = await lab.openSession();
    const deltas = 20_000;
    const content = "0123456789".repeat(20_000);
    const write = { call: "write_file", args: { file_path: "big-{turn}.txt", content }, deltas };
    const { cpu } = await timed(() => lab.run(session, [[write], DONE]));
    const { entries } = await lab.model.take();
    await session.dispose();
    return { cpu_per_delta_us: (cpu * 1000) / deltas, gap_ms: gapsOf(entries)[0] };
  },

  /** A turn's quick calls, 1, 8 and 32 of them: from the reply's end to the next request. */
  async "tool-calls"(lab) {
    await warmUp(lab);
    const metrics = {};
    // The floor for a command on this machine now: the shell alone, started from here.
    metrics.shell_alone_ms = [];
    for (let i = 0; i < 20; i++) {
      const start = now();
      await once(spawn("bash", ["-lc", "true"], { cwd: lab.workspaceDir }), "exit");
      metrics.shell_alone_ms.push(now() - start);
    }
    for (const [name, call, turns] of [
      ["read", READ, 40],
      ["exec", TRUE, 20],
    ]) {
      for (const count of [1, 8, 32]) {
        const session = await lab.openSession();
        const { cpu } = await timed(() =>
          lab.run(session, [{ repeat: turns, step: [{ ...call, count }] }, DONE]),
        );
        const { entries } = await lab.model.take();
        metrics[`${name}_${count}_ms`] = gapsOf(entries).slice(3);
        metrics[`${name}_${count}_cpu_ms`] = cpu / turns;
        await session.dispose();
      }
    }
    return metrics;
  },

  /** The reply goes on for half a second while a person takes one second over its first call. */
  async approval(lab) {
    await warmUp(lab);
    const metrics = { text_held_back_ms: [], request_end_late_ms: [] };
    for (let i = 0; i < 3; i++) {
      const session = await lab.openSession();
      let late = 0;
      let ended = 0;
      let decided = false;
      await lab.run(session, [[TRUE, { wait: 500 }, { text: 10, size: 9 }], DONE], {
        approve: async () => {
          await sleep(1000);
          decided = true;
          return "allow";
        },
        onRecord: (record) => {
          const { type } = record.payload;
          if (type === "partial_text" && record.payload.text && !late) late = now();
          if (type === "request_end" && !ended) ended = now();
        },
      });
      const { entries } = await lab.model.take();
      if (!decided) throw new Error("the call was never put to the approver");
      metrics.text_held_back_ms.push(late - entries[0].marks[2]);
      metrics.request_end_late_ms.push(ended - entries[0].end);
      await session.dispose();
    }
    return metrics;
  },

  /** Children that read one file and answer: one, then eight at once, waited for and in the background. */
  async subagents(lab) {
    await warmUp(lab);
    const metrics = {};
    const steps = [[READ], [{ text: 50 }]];
    const child = scriptPrompt(steps);
    const isChild = (entry) => entry.script === JSON.stringify(steps);
    for (const [name, count, background] of [
      ["one", 1, false],
      ["eight", 8, false],
      ["eight_background", 8, true],
    ]) {
      const first = [];
      const last = [];
      const gap = [];
      const spent = [];
      const heapBefore = liveHeapMb();
      let connections = 0;
      const rounds = 8;
      for (let i = 0; i < rounds; i++) {
        const session = await lab.openSession();
        const call = {
          call: "run_subagent",
          args: {
            description: "read a file",
            prompt: child,
            ...(background ? { run_in_background: true } : {}),
          },
          count,
        };
        const { cpu } = await timed(() =>
          lab.run(session, [[call], DONE], { quiescent: background }),
        );
        const taken = await lab.model.take();
        await session.dispose();
        connections += taken.connections;
        if (i < 2) continue;
        const [parent, ...rest] = taken.entries;
        const starts = rest.filter((entry) => isChild(entry) && entry.turn === 0);
        const parentNext = rest.find((entry) => !isChild(entry));
        first.push(starts[0].arrive - parent.end);
        last.push(starts.at(-1).arrive - parent.end);
        gap.push(parentNext.arrive - parent.end);
        spent.push(cpu / count);
      }
      metrics[`${name}_first_request_ms`] = first;
      if (count > 1) metrics[`${name}_last_request_ms`] = last;
      metrics[`${name}_parent_next_ms`] = gap;
      metrics[`${name}_cpu_per_child_ms`] = spent;
      metrics[`${name}_connections_n`] = connections / rounds;
      metrics[`${name}_heap_kept_mb`] = liveHeapMb() - heapBefore;
    }
    metrics.rss_mb = maxRssMb();
    return metrics;
  },

  /** A command that prints 200 MB. */
  async "big-output"(lab) {
    await warmUp(lab);
    const cmd = "yes 0123456789012345678901234567890123456789 | head -c 200000000";
    const start = now();
    await exec("bash", ["-c", `${cmd} > /dev/null`]);
    const alone = now() - start;
    const session = await lab.openSession();
    const heapBefore = liveHeapMb();
    const { cpu, result: records } = await timed(() =>
      lab.run(session, [
        [{ call: "exec_command", args: { description: "print a lot", cmd } }],
        DONE,
      ]),
    );
    const { entries } = await lab.model.take();
    const metrics = {
      command_alone_ms: alone,
      gap_ms: gapsOf(entries)[0],
      cpu_ms: cpu,
      records_n: records,
      request_kb: entries[1].bytes / 1024,
      rss_mb: maxRssMb(),
      heap_kept_mb: liveHeapMb() - heapBefore,
    };
    await session.dispose();
    return metrics;
  },

  /** The user stops in each phase of a turn: until the run has returned, and what is left running. */
  async stop(lab) {
    await warmUp(lab);
    const metrics = {};
    const sleepCall = {
      call: "exec_command",
      args: { description: "wait", cmd: "sleep 300 & sleep 300" },
    };
    const phases = {
      stream: { script: [HANG], on: "partial_text" },
      command: { script: [[sleepCall], DONE], on: "request_end" },
      approval: { script: [[TRUE], DONE], on: "tool_call", approve: () => new Promise(() => {}) },
      subagent: {
        script: [
          [{ call: "run_subagent", args: { description: "hang", prompt: scriptPrompt([HANG]) } }],
          DONE,
        ],
        on: "partial_text",
      },
      reconnect: { script: [[{ fail: 500 }]], on: "request_end" },
      compaction: { script: [DONE, HANG], on: "request_begin", compact: true },
    };
    for (const [name, { script, on, approve, compact }] of Object.entries(phases)) {
      const took = [];
      let left = 0;
      for (let i = 0; i < 4; i++) {
        const session = await lab.openSession();
        const controller = new AbortController();
        const { signal } = controller;
        let stopped = 0;
        const onRecord = (record) => {
          if (stopped || record.payload.type !== on) return;
          stopped = Infinity;
          // A moment later, so that the phase is under way and not just announced.
          setTimeout(() => {
            stopped = now();
            controller.abort();
          }, 100);
        };
        if (compact) {
          await lab.run(session, script);
          for await (const record of session.compact({ signal })) onRecord(record);
        } else {
          await lab.run(session, script, { signal, onRecord, ...(approve ? { approve } : {}) });
        }
        took.push(now() - stopped);
        await sleep(300);
        left += (await childProcesses()).length;
        await session.dispose();
        await lab.model.take();
      }
      metrics[`${name}_ms`] = took;
      metrics[`${name}_processes_left_n`] = left;
    }
    return metrics;
  },

  /** The same through the server: a new Session's first message, a turn's gap, a long reply. */
  async server(lab) {
    const server = await openServer(lab);
    const metrics = { create_ms: [], task_to_request_ms: [] };
    /** Runs one Task and reads its stream until the Session is idle again. */
    const run = async (sessionId, steps, onFrame = () => {}) => {
      let started = false;
      let posted = 0;
      await server.follow(
        sessionId,
        (event, frame) => {
          onFrame(event, frame);
          if (event !== "server_event" || !frame.includes('"task_state"')) return false;
          if (frame.includes('"state":"running"')) started = true;
          return started && frame.includes('"state":"idle"');
        },
        () => {
          posted = now();
          void server.startTask(sessionId, steps);
        },
      );
      return posted;
    };
    /** The Task's own requests: a Session's first Task also asks for a title. */
    const requests = async (steps) =>
      (await lab.model.take()).entries.filter((e) => e.script === JSON.stringify(steps));

    for (let i = 0; i < 12; i++) {
      const start = now();
      const sessionId = await server.createSession();
      const created = now();
      const posted = await run(sessionId, [DONE]);
      const [first] = await requests([DONE]);
      if (i < 4) continue;
      metrics.create_ms.push(created - start);
      metrics.task_to_request_ms.push(first.arrive - posted);
    }
    for (const [name, call, turns] of [
      ["read", READ, 40],
      ["exec", TRUE, 20],
    ]) {
      const steps = [{ repeat: turns, step: [call] }, DONE];
      await run(await server.createSession(), steps);
      metrics[`${name}_gap_ms`] = gapsOf(await requests(steps)).slice(3);
    }
    const deltas = 50_000;
    const steps = [[{ text: deltas }]];
    const sessionId = await server.createSession();
    const before = await server.cpu();
    let last = 0;
    await run(sessionId, steps, (event, frame) => {
      if (event === "record" && frame.includes("partial_text")) last = now();
    });
    const [reply] = await requests(steps);
    metrics.stream_cpu_per_delta_us = (((await server.cpu()) - before) * 1000) / deltas;
    metrics.stream_last_delta_late_ms = last - reply.last;
    metrics.rss_mb = await server.memoryMb();
    await server.close();
    return metrics;
  },
};

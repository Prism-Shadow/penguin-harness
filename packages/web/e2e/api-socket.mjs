/**
 * The page's API socket, watched and steered from a spec. Every API call rides it
 * (`packages/web/src/api/socket.ts`), so `page.route` and `waitForResponse`, which see plain
 * HTTP only, see none of them.
 */

/** One frame of the API socket, or null for anything that is not JSON. */
function socketFrame(message) {
  try {
    return JSON.parse(typeof message === "string" ? message : message.toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Watches — and steers — the page's API socket, the transport every call now rides
 * (`packages/web/src/api/socket.ts`): a call is one `{ id, call: { method, path, body } }`
 * frame out, and its answer one `{ id, status, body }` frame back (`stream` frames follow for
 * an event stream). `page.route` and `waitForResponse` see plain HTTP only, so a test that
 * keeps waiting on them would wait for nothing: the frames below are what these tests hold
 * back, slow down and judge.
 *
 * Installed before `goto`. Returns the frames seen, and the handles used below:
 * - `onCall(fn)` / `onAnswer(fn)` — called with each call frame, or each answer frame and its
 *   call, after registration;
 * - `silence(call)` — stop forwarding that subscription while other calls and retries continue;
 * - `slowDown(fn)` — forward each call after the milliseconds returned by `fn(call)`.
 *   The function may also wait for a test-controlled release before returning the delay;
 * - `cutAt(test, when)` — the connection ends once, at the next call `test(call)` accepts: before
 *   the server has it (`"call"`), or when its answer comes back, before the page has that
 *   (`"answer"`). The page connects again as it would. Returns a promise for that moment;
 * - `nextCall(test)` — a promise for the next call frame `test(call)` accepts;
 * - `nextAnswer(test)` — a promise for the next answer frame whose call `test(call)` accepts;
 * - `answer(method, path, { status, body })` — answer every later call to exactly that method
 *   and path here, the way the server would, without forwarding it. Faked answers are not
 *   recorded in `answers`.
 */
export async function watchSocket(page, { forwardPath } = {}) {
  const silent = new Set();
  const calls = [];
  const answers = [];
  const callHooks = [];
  const answerHooks = [];
  const callWaiters = [];
  const answerWaiters = [];
  const fakes = [];
  let slowdown = null;
  let cut = null;
  const streams = new Map();
  const callOf = new Map();

  await page.routeWebSocket(
    (url) => url.pathname === "/api/socket",
    (ws) => {
      const server = ws.connectToServer();
      let ended = false;
      /** Ends the connection when this is the moment asked for; says whether it has ended. */
      const ends = (call, when) => {
        if (!ended && call !== undefined && cut?.when === when && cut.test(call)) {
          ended = true;
          const { done } = cut;
          cut = null;
          void Promise.allSettled([ws.close(), server.close()]).then(() => done(call));
        }
        return ended;
      };
      ws.onMessage(async (message) => {
        const frame = socketFrame(message);
        // A cancel (`{ id, cancel: true }`) names no endpoint and is not a call.
        if (frame === null || frame.call === undefined) {
          server.send(message);
          return;
        }
        const call = {
          id: frame.id,
          method: frame.call.method,
          path: frame.call.path,
          body: frame.call.body,
        };
        if (frame.call.headers?.accept === "text/event-stream")
          streams.set(call.path, { ws, id: call.id });
        callOf.set(call.id, call);
        calls.push(call);
        for (const hook of callHooks) hook(call);
        if (ends(call, "call")) return;
        const fake = fakes.find((f) => f.method === call.method && f.path === call.path);
        if (fake !== undefined) {
          for (let i = callWaiters.length - 1; i >= 0; i -= 1) {
            if (callWaiters[i].test(call)) callWaiters.splice(i, 1)[0].resolve(call);
          }
          const response =
            typeof fake.response === "function" ? await fake.response(call) : fake.response;
          ws.send(
            JSON.stringify({
              id: call.id,
              status: response.status,
              headers: { "content-type": "application/json" },
              body: response.body,
            }),
          );
          return;
        }
        for (let i = callWaiters.length - 1; i >= 0; i -= 1) {
          if (callWaiters[i].test(call)) callWaiters.splice(i, 1)[0].resolve(call);
        }
        const delay = slowdown === null ? 0 : await slowdown(call);
        const path = forwardPath?.(call.path) ?? call.path;
        const forwarded =
          path === call.path
            ? message
            : JSON.stringify({ ...frame, call: { ...frame.call, path } });
        if (delay > 0) setTimeout(() => server.send(forwarded), delay);
        else server.send(forwarded);
      });
      server.onMessage((message) => {
        const frame = socketFrame(message);
        if (frame !== null && typeof frame.id === "number") {
          answers.push(frame);
          const call = callOf.get(frame.id);
          if (silent.has(call)) return;
          if (ends(call, "answer")) return;
          if (call !== undefined) for (const hook of answerHooks) hook(frame, call);
          for (let i = answerWaiters.length - 1; i >= 0; i -= 1) {
            const waiter = answerWaiters[i];
            if (call !== undefined && waiter.test(call)) {
              answerWaiters.splice(i, 1)[0].resolve(frame);
            }
          }
        }
        if (!ended) ws.send(message);
      });
    },
  );

  return {
    calls,
    answers,
    onCall: (fn) => callHooks.push(fn),
    onAnswer: (fn) => answerHooks.push(fn),
    silence: (call) => silent.add(call),
    cutAt: (test, when) => new Promise((done) => (cut = { test, when, done })),
    slowDown: (fn) => {
      slowdown = fn;
    },
    nextCall: (test) => new Promise((resolve) => callWaiters.push({ test, resolve })),
    nextAnswer: (test) => new Promise((resolve) => answerWaiters.push({ test, resolve })),
    answer: (method, path, response) => fakes.push({ method, path, response }),
    emit(path, event, data) {
      const stream = streams.get(path);
      if (!stream) throw new Error("The page has not subscribed to " + path);
      stream.ws.send(JSON.stringify({ id: stream.id, event, data: JSON.stringify(data) }));
    },
  };
}

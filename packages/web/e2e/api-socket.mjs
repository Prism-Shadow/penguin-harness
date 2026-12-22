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
 * - `nextCall(test)` — a promise for the next call frame `test(call)` accepts;
 * - `nextAnswer(test)` — a promise for the next answer frame whose call `test(call)` accepts;
 * - `answerLate(test, wait)` — hold back the server's answer to each call `test(call)` accepts
 *   until the promise from `wait(call)` settles; the server has done its work by then;
 * - `answer(method, path, { status, body })` — answer every later call to that method and path
 *   (a string, or a pattern for a path with a query) here, the way the server would, without
 *   forwarding it. Faked answers are not recorded in `answers`. Returns a function that ends it.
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
  const late = [];
  let slowdown = null;
  const streams = new Map();
  const callOf = new Map();

  await page.routeWebSocket(
    (url) => url.pathname === "/api/socket",
    (ws) => {
      const server = ws.connectToServer();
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
        const fake = fakes.find(
          (f) =>
            f.method === call.method &&
            (typeof f.path === "string" ? f.path === call.path : f.path.test(call.path)),
        );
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
      server.onMessage(async (message) => {
        const frame = socketFrame(message);
        const asked = frame === null ? undefined : callOf.get(frame.id);
        const hold = asked && late.find((entry) => entry.test(asked));
        if (hold) await hold.wait(asked);
        if (frame !== null && typeof frame.id === "number") {
          answers.push(frame);
          const call = callOf.get(frame.id);
          if (silent.has(call)) return;
          if (call !== undefined) for (const hook of answerHooks) hook(frame, call);
          for (let i = answerWaiters.length - 1; i >= 0; i -= 1) {
            const waiter = answerWaiters[i];
            if (call !== undefined && waiter.test(call)) {
              answerWaiters.splice(i, 1)[0].resolve(frame);
            }
          }
        }
        ws.send(message);
      });
    },
  );

  return {
    calls,
    answers,
    onCall: (fn) => callHooks.push(fn),
    onAnswer: (fn) => answerHooks.push(fn),
    silence: (call) => silent.add(call),
    slowDown: (fn) => {
      slowdown = fn;
    },
    answerLate: (test, wait) => late.push({ test, wait }),
    nextCall: (test) => new Promise((resolve) => callWaiters.push({ test, resolve })),
    nextAnswer: (test) => new Promise((resolve) => answerWaiters.push({ test, resolve })),
    answer: (method, path, response) => {
      const fake = { method, path, response };
      fakes.push(fake);
      return () => fakes.splice(fakes.indexOf(fake), 1);
    },
    emit(path, event, data) {
      const stream = streams.get(path);
      if (!stream) throw new Error("The page has not subscribed to " + path);
      stream.ws.send(JSON.stringify({ id: stream.id, event, data: JSON.stringify(data) }));
    },
  };
}

/**
 * Every API call the page makes, whichever way it travels: a frame of the API socket or a plain
 * HTTP request (uploads, downloads, a page's first load). A check that nothing was sent has to
 * read this: `page.on("request")` alone sees no call that rides the socket, so such a check
 * could never fail.
 *
 * Installed before `goto`. Returns the socket's handles (`watchSocket`) and:
 * - `api` — one `{ at, method, path, body, status }` per call, oldest first; `status` is null
 *   until the answer comes, and `body` is what the page sent (undefined when it is not JSON);
 * - `sent(method, path)` — those calls with that method and a path the pattern matches; pass
 *   null for any method.
 */
export async function watchApi(page, options) {
  const socket = await watchSocket(page, options);
  const api = [];
  const ofCall = new Map();
  const record = (key, method, path, body) => {
    const entry = { at: Date.now(), method, path, body, status: null };
    ofCall.set(key, entry);
    api.push(entry);
  };
  socket.onCall((call) => record(call, call.method, call.path, call.body));
  socket.onAnswer((frame, call) => {
    if (typeof frame.status === "number") ofCall.get(call).status = frame.status;
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/")) return;
    let body;
    try {
      body = request.postDataJSON() ?? undefined;
    } catch {
      body = undefined; // an upload's bytes
    }
    record(request, request.method(), url.pathname + url.search, body);
  });
  page.on("response", (response) => {
    const entry = ofCall.get(response.request());
    if (entry !== undefined) entry.status = response.status();
  });
  return {
    ...socket,
    api,
    sent: (method, path) =>
      api.filter((call) => (method === null || call.method === method) && path.test(call.path)),
  };
}

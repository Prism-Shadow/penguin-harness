/** Give the preferred origin the same head start as the website's reachability check.
 * The actual document doubles as the probe. A slow origin can still win if a mirror fails. */
const PREFERRED_HEAD_START_MS = 800;

/** Only applies before response headers, and only when another download address is available. */
export const MIRRORED_CONNECT_MS = 2500;

/** Read-only documents only. The reader validates each result without publishing it.
 * Only the winner may update the caller's cache, ETag or sticky address. */
export async function firstDocument<T>(
  addresses: readonly string[],
  read: (address: string, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const { signal } = controller;
  if (addresses.length === 1) return read(addresses[0]!, signal);
  if (addresses.length === 0) throw new Error("No document address");
  const failures: string[] = [];
  let next = 0;
  let pending = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const start = () => {
        if (signal.aborted || next >= addresses.length) return;
        clearTimeout(timer);
        const index = next++;
        pending++;
        if (next < addresses.length) timer = setTimeout(start, PREFERRED_HEAD_START_MS);
        read(addresses[index]!, signal).then(resolve, (err: unknown) => {
          pending--;
          failures[index] = err instanceof Error ? err.message : String(err);
          if (pending !== 0) return;
          if (next < addresses.length) start();
          else reject(new Error(failures.join("; ")));
        });
      };
      start();
    });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** A mirror can take over a stalled connection, but never cut a healthy body transfer short. */
export async function fetchWithFallback(
  fetchImpl: typeof fetch,
  address: string,
  init: RequestInit & { signal: AbortSignal },
  hasFallback: boolean,
): Promise<Response> {
  if (!hasFallback) return fetchImpl(address, init);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("connection timed out")),
    MIRRORED_CONNECT_MS,
  );
  try {
    return await fetchImpl(address, {
      ...init,
      signal: AbortSignal.any([init.signal, controller.signal]),
    });
  } finally {
    clearTimeout(timer);
  }
}

export interface ExperimentModelConfig {
  url: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
}

export interface ExperimentModelClient {
  completeJson<T>(args: { system: string; user: string }): Promise<T>;
}

export interface ExperimentModelClientOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

function chatCompletionsUrl(base: string): string {
  const trimmed = base.replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

function parseJsonContent(content: string): unknown {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const text = fenced?.[1] ?? trimmed;
  return JSON.parse(text);
}

/** OpenAI-compatible chat client used by the reference experiment drivers. */
export function createExperimentModelClient(
  config: ExperimentModelConfig,
  options: ExperimentModelClientOptions = {},
): ExperimentModelClient {
  const fetchImpl = options.fetch ?? fetch;
  const endpoint = chatCompletionsUrl(config.url);
  return {
    async completeJson<T>(args: { system: string; user: string }): Promise<T> {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(config.apiKey !== undefined ? { authorization: `Bearer ${config.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: args.system },
            { role: "user", content: args.user },
          ],
          temperature: 0,
          stream: false,
        }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(
          `Experiment model responded with HTTP ${res.status}: ${text.slice(0, 512)}`,
        );
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new Error("Experiment model returned non-JSON HTTP body.");
      }
      const content = (parsed as { choices?: Array<{ message?: { content?: unknown } }> })
        .choices?.[0]?.message?.content;
      if (typeof content !== "string") {
        throw new Error("Experiment model returned no message content.");
      }
      try {
        return parseJsonContent(content) as T;
      } catch {
        throw new Error("Experiment model returned invalid JSON content.");
      }
    },
  };
}

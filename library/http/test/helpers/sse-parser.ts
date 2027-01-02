/**
 * The text/event-stream reader a test needs: what this server's SSE writer emits, parsed back
 * to events (src/socket-sse-text.ts writes them). Re-exports the shared parser from
 * `@prismshadow/penguin-testing`.
 */
export { SseParser } from "@prismshadow/penguin-testing/edges";

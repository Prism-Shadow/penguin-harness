/**
 * SSE event channel and channel hub.
 *
 * The single definition now lives in `@prismshadow/penguin-library-http/channel` so host and
 * transport layers do not depend on `library/session`; re-exported here unchanged for existing
 * session/runtime callers.
 */
export {
  Channel,
  ChannelHub,
  type ChannelEvent,
  type ChannelHubOptions,
  type ChannelListener,
  type ChannelOptions,
} from "@prismshadow/penguin-library-http/channel";

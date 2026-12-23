/** How the Agents panel's body shares a low window, in CSS: `@container/agents` is that body. */

/**
 * The panel's body is too low for the call graph and a conversation under it: the graph gives way
 * to a line that names the subagent and lists the others. Only the room decides, never a question
 * that arrives, so nothing moves while somebody reads.
 */
export const HIDDEN_WHEN_LOW = "[@container_agents_(height<40rem)]:hidden";
export const SHOWN_WHEN_LOW = "hidden [@container_agents_(height<40rem)]:flex";
/**
 * The conversation's end in a low panel stands closer to the message box, so a question at the end
 * shows its title too.
 */
export const STREAM_WHEN_LOW =
  "[@container_agents_(height<40rem)]:[&_[data-slot=message-scroller-content]]:pb-2";
/**
 * The message box in a low panel keeps its field and lets its details go; in one that has no room
 * for both, the conversation keeps the room, unless somebody is typing.
 */
export const COMPOSER_WHEN_LOW =
  "[@container_agents_(height<24rem)]:[&_[data-slot=prompt-input-details]]:hidden [@container_agents_(height<10rem)]:not-focus-within:hidden";

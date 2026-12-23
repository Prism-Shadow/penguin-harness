/** How the Agents panel's body shares a low window, in CSS: `@container/agents` is that body. */

/**
 * The panel's body is too low for the call graph and a conversation under it: the graph gives way
 * to a line that names the subagent and lists the others. The graph and the bars take about 355 px,
 * and a question with its command and buttons 220; in a narrow panel, where the command wraps and
 * the buttons stand one over the other, 300 and more. Only the room decides, never a question that
 * arrives, so nothing moves while somebody reads.
 */
export const HIDDEN_WHEN_LOW =
  "[@container_agents_(height<36rem)]:hidden [@container_agents_(width<26rem)_and_(height<44rem)]:hidden";
export const SHOWN_WHEN_LOW =
  "hidden [@container_agents_(height<36rem)]:flex [@container_agents_(width<26rem)_and_(height<44rem)]:flex";
/**
 * The conversation's end in a low panel stands closer to the message box, so a question at the end
 * shows its title too. In one with hardly any room no row stays pinned over the question's command.
 */
export const STREAM_WHEN_LOW =
  "[@container_agents_(height<36rem)]:[&_[data-slot=message-scroller-content]]:pb-2 [@container_agents_(width<26rem)_and_(height<44rem)]:[&_[data-slot=message-scroller-content]]:pb-2 [@container_agents_(height<14rem)]:[&_[data-sticky-head]]:static";
/**
 * The message box in a low panel keeps its field and lets its details go; in one that has no room
 * for both, the conversation keeps the room, unless somebody is typing.
 */
export const COMPOSER_WHEN_LOW =
  "[@container_agents_(height<24rem)]:[&_[data-slot=prompt-input-details]]:hidden [@container_agents_(height<14rem)]:not-focus-within:hidden";

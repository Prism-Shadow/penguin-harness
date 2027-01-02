/**
 * The user channel's key in ChannelHub: where a user's server events are published, and what the
 * event stream subscribes to. Lives in the HTTP library so both the platform scheduler and the
 * server's event routes share one definition without crossing the server package boundary.
 */
export function userChannelKey(userId: string): string {
  return `user:${userId}`;
}

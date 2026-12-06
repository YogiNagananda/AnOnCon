type VersionedMessage = {
  id: string;
  created_at: string;
  updated_at?: string;
};

// A realtime event may arrive before either the history or send response.
// Keep the latest version and never render two copies of the same message.
export function mergeMessages<T extends VersionedMessage>(existing: T[], incoming: T[]): T[] {
  const byId = new Map(existing.map((message) => [message.id, message]));
  for (const message of incoming) {
    const previous = byId.get(message.id);
    if (!previous || Date.parse(previous.updated_at ?? previous.created_at) <=
      Date.parse(message.updated_at ?? message.created_at)) {
      byId.set(message.id, message);
    }
  }
  return [...byId.values()].sort((a, b) =>
    Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id)
  );
}

export const CHAT_INBOX_REFRESH = 'anon:chat-inbox-refresh';
export const CONNECTION_REQUESTS_REFRESH = 'anon:connection-requests-refresh';
export const CHAT_INCOMING_FALLBACK = 'anon:chat-incoming-fallback';

export type IncomingRequest = { id: string; created_at: string };

export type IncomingMessage = { id: string; chat_id: string; created_at: string; read_at?: string | null };

export function recentSignalStart(checkedAt: string) {
  return new Date(Date.parse(checkedAt) - 4000).toISOString();
}

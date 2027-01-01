/**
 * KHAN AI live room client.
 *
 * The room is a shared space on the core: every visitor talks to the same
 * agent, messages are persisted on the server and broadcast live to everyone
 * who is connected.
 */
import { core, getBaseUrl } from "./core";
import type { RoomInfo, RoomMessage, RoomPresence } from "./types";

const json = (body: unknown) => JSON.stringify(body);

/** A stable-ish id for this visitor so presence is per browser. */
export const guestKey = (): string => {
  const key = "khan.guest.v1";
  try {
    const existing = globalThis.localStorage?.getItem(key);
    if (existing) return existing;
    const fresh = `g_${Math.random().toString(36).slice(2, 10)}`;
    globalThis.localStorage?.setItem(key, fresh);
    return fresh;
  } catch {
    return `g_${Math.random().toString(36).slice(2, 10)}`;
  }
};

export const room = {
  /** Is the real core reachable? The room needs it for shared messages. */
  connected: () => core.mode() === "remote",

  base: () => getBaseUrl(),

  async rooms(): Promise<RoomInfo[]> {
    const res = await fetch(`${getBaseUrl()}/rooms`).catch(() => null);
    if (!res || !res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return data.rooms ?? [];
  },

  async presence(roomId = "lobby"): Promise<RoomPresence | null> {
    const res = await fetch(`${getBaseUrl()}/rooms/${roomId}/presence`).catch(() => null);
    if (!res || !res.ok) return null;
    return (await res.json()) as RoomPresence;
  },

  /**
   * Announce this visitor as present in the room. The core counts real
   * visitors (TTL based), so joining without this call would show 0 online.
   */
  async join(roomId = "lobby", sessionKey = ""): Promise<RoomPresence | null> {
    const res = await fetch(`${getBaseUrl()}/rooms/${roomId}/presence`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json({ session_key: sessionKey, name: sessionKey }),
    }).catch(() => null);
    if (!res || !res.ok) return null;
    return (await res.json()) as RoomPresence;
  },

  async messages(roomId = "lobby", limit = 60): Promise<RoomMessage[]> {
    const res = await fetch(`${getBaseUrl()}/rooms/${roomId}/messages?limit=${limit}`).catch(
      () => null,
    );
    if (!res || !res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return data.messages ?? [];
  },

  /**
   * Post a message. The core stores it, then KHAN AI answers in the room.
   * Returns the user's message and the agent's reply.
   */
  async send(
    roomId: string,
    author: string,
    text: string,
    sessionKey: string,
  ): Promise<{ message: RoomMessage; reply: RoomMessage } | null> {
    const res = await fetch(`${getBaseUrl()}/rooms/${roomId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json({ room_id: roomId, author, text, session_key: sessionKey }),
    }).catch(() => null);
    if (!res || !res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.message || !data?.reply) return null;
    return { message: data.message, reply: data.reply };
  },
};

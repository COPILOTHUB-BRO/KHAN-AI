/**
 * Local credential vault.
 *
 * Keys bound in the Credential Uplink are kept in this browser so the agent
 * can talk to the provider directly (this is what makes the chat feel like
 * Gemini / ChatGPT even when the Python core is not running). When the KHAN
 * AI core is reachable the same key is also sent to the core, which keeps its
 * own copy in its local database.
 */
const STORE_KEY = "khan.credentials.v1";

export interface LocalKey {
  name: string;
  value: string;
  savedAt: string;
}

let cache: LocalKey[] | null = null;

function read(): LocalKey[] {
  if (cache) return cache;
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    cache = raw ? (JSON.parse(raw) as LocalKey[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(list: LocalKey[]) {
  cache = list;
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

export function listLocalKeys(): LocalKey[] {
  return read();
}

export function getLocalKey(name: string): string {
  return read().find((k) => k.name === name)?.value ?? "";
}

export function setLocalKey(name: string, value: string) {
  const list = read();
  const next = list.filter((k) => k.name !== name);
  next.push({ name, value, savedAt: new Date().toISOString() });
  write(next);
}

export function clearLocalKey(name: string) {
  write(read().filter((k) => k.name !== name));
}

export function maskKey(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

/** Names of the keys held in this browser's vault. */
export function localKeyNames(): string[] {
  return read().map((k) => k.name);
}
